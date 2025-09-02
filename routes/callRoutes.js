// routes/callRoutes.js  (Exotel bulk + AI IVR + campaigns + RAG + callbacks)

const express = require("express");
const router = express.Router();
const axios = require("axios");
const Contact = require("../models/Contact");
const CallLog = require("../models/CallLog");
const Campaign = require("../models/Campaign");
const { getAiResponse } = require("../services/aiService");

// Accept both urlencoded (Exotel) and JSON (your frontend)
router.use(express.urlencoded({ extended: true }));
router.use(express.json());

console.log("🧩 exotel bulk AI router LOADED");
router.use((req, _res, next) => {
  console.log(`🛰️ exotel: ${req.method} ${req.originalUrl}`);
  next();
});

// ENV
const MOUNT_BASE = process.env.EXOTEL_ROUTE_BASE || "/api/calls";
const BASE_URL = (process.env.YOUR_SERVER_URL || "").replace(/\/+$/, "");
const ACCOUNT_SID = process.env.OZONETEL_ACCOUNT_SID;
const API_KEY = process.env.OZONETEL_API_KEY;
const API_TOKEN = process.env.OZONETEL_API_TOKEN;
const EXOPHONE = digits(process.env.OZONETEL_EXOPHONE_NUMBER || "919513886363");
const FLOW_URL = process.env.EXOTEL_FLOW_URL || ""; // Flow Builder Start Voice URL OR direct /ai-ivr URL
const AGENT_DEFAULT = digits(process.env.EXOTEL_AGENT_NUMBER || "918261903871");
const AI_TOKEN = process.env.EXOTEL_AI_TOKEN || ""; // protect /ai-ivr

function digits(n) { return String(n || "").replace(/\D/g, ""); }
function escapeXml(s = "") {
  // For text nodes
  return String(s).replace(/[<>&'"]/g, c => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", "'":"&apos;", '"':"&quot;" }[c]));
}
function xmlAttr(s = "") {
  // For XML attribute values (e.g., action="...") we must escape &, ", <
  return String(s).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
}
function xml(res, body, tag) {
  res.set("Content-Type", "text/xml");
  res.set("Cache-Control", "no-store");
  res.send(body);
  console.log(`📨 ${tag} XML (${Buffer.byteLength(body, "utf8")}b)`);
}
function withinIST(hours = "09:00-21:00") {
  try {
    const [start, end] = hours.split("-");
    const now = new Date();
    const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
    const hh = String(ist.getUTCHours()).padStart(2, "0");
    const mm = String(ist.getUTCMinutes()).padStart(2, "0");
    const cur = `${hh}:${mm}`;
    return cur >= start && cur <= end;
  } catch { return true; }
}
function chunk(arr, size) {
  return arr.reduce((a, it, i) => { (a[Math.floor(i / size)] ||= []).push(it); return a; }, []);
}
function validateEnvOr500(res) {
  const missing = [
    "OZONETEL_ACCOUNT_SID",
    "OZONETEL_API_KEY",
    "OZONETEL_API_TOKEN",
    "OZONETEL_EXOPHONE_NUMBER",
    "YOUR_SERVER_URL",
    "EXOTEL_FLOW_URL",
  ].filter(k => !process.env[k]);
  if (missing.length) { res.status(500).json({ error: "Missing env", missing }); return false; }
  return true;
}
function buildUrl(base, params) {
  const u = new URL(base);
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, String(v));
  });
  return u.toString();
}

// ── Status (debug)
router.get("/status", async (_req, res) => {
  const missing = [
    "OZONETEL_ACCOUNT_SID","OZONETEL_API_KEY","OZONETEL_API_TOKEN",
    "OZONETEL_EXOPHONE_NUMBER","YOUR_SERVER_URL","EXOTEL_FLOW_URL"
  ].filter(k => !process.env[k]);
  res.json({ ok: missing.length === 0, flowUrl: FLOW_URL, baseUrl: BASE_URL, mountBase: MOUNT_BASE, missing });
});

// ── Logs / Campaigns
router.get("/logs", async (_req, res) => {
  try {
    const logs = await CallLog.find({}).populate("contact").populate("campaign").sort({ createdAt: -1 }).limit(50);
    res.json({ logs });
  } catch (e) { console.error("💥 get logs error:", e); res.status(500).json({ error: "Failed to get call logs", details: e.message }); }
});
router.get("/campaigns", async (_req, res) => {
  try {
    const campaigns = await Campaign.find({}).sort({ createdAt: -1 }).limit(20);
    res.json({ campaigns });
  } catch (e) { console.error("💥 get campaigns error:", e); res.status(500).json({ error: "Failed to get campaigns", details: e.message }); }
});
router.get("/debug-xml", (_req, res) =>
  xml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Debug OK</Say><Hangup/></Response>`, "DEBUG")
);

// ── Fallback
router.all("/fallback", (req, res) => {
  console.log("🔄 Fallback:", { method: req.method, query: req.query, body: req.body });
  xml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, an error occurred.</Say><Hangup/></Response>`, "FALLBACK");
});

// ── Status callback (GET + POST)
router.all("/status-callback", async (req, res) => {
  try {
    const b = { ...(req.query || {}), ...(req.body || {}) };
    console.log("📬 StatusCB:", b);

    const update = {
      status: b.Status || b.CallStatus || undefined,
      duration: b.Duration || b.CallDuration || undefined,
      from: digits(b.From || b.CallFrom || ""),
      to: digits(b.To || b.CallTo || ""),
      leg1: { status: b.Leg1Status, reason: b.Leg1StatusReason },
      leg2: { status: b.Leg2Status, reason: b.Leg2StatusReason },
      recordingUrl: b.RecordingUrl || b.RecordingURL || undefined,
      endTime: b.EndTime || undefined,
      raw: b,
    };
    const sid = b.CallSid || b.Sid || b.sid;
    if (sid) await CallLog.findOneAndUpdate({ sid }, { $set: update }, { upsert: false });
    res.sendStatus(204);
  } catch (e) {
    console.error("⚠️ status-callback save:", e.message);
    res.sendStatus(204);
  }
});

// ── Simple bulk start (all contacts)
router.post("/start", async (_req, res) => {
  try {
    if (!validateEnvOr500(res)) return;
    const contacts = await Contact.find({}).lean();
    if (!contacts.length) return res.status(404).json({ msg: "No contacts to call." });

    const auth = `Basic ${Buffer.from(`${API_KEY}:${API_TOKEN}`).toString("base64")}`;
    const connectUrl = `https://api.exotel.com/v1/Accounts/${ACCOUNT_SID}/Calls/connect.json`;
    const results = [];

    for (const c of contacts) {
      try {
        const customer = digits(c.phoneNumber);
        if (!customer) { results.push({ contact: c.phoneNumber, status: "skipped" }); continue; }

        await CallLog.create({ contact: c._id, customer, status: "initiating" });

        const params = new URLSearchParams();
        params.append("From", customer);
        params.append("CallerId", EXOPHONE);
        params.append("CallType", "trans");
        params.append("Url", FLOW_URL);
        params.append("Method", "POST");
        params.append("FallbackUrl", `${BASE_URL}${MOUNT_BASE}/fallback`);
        params.append("StatusCallback", `${BASE_URL}${MOUNT_BASE}/status-callback`);

        const resp = await axios.post(connectUrl, params, {
          headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
          timeout: 30000,
        });
        const sid = resp.data?.Call?.Sid || resp.data?.sid;
        await CallLog.findOneAndUpdate({ customer, status: "initiating" }, { $set: { sid, status: "initiated" } });
        results.push({ contact: customer, status: "initiated", sid });
      } catch (e) {
        console.error("❌ connect error:", e.response?.data || e.message);
        results.push({ contact: c.phoneNumber, status: "failed", error: e.message });
      }
    }
    const total = results.length, ok = results.filter(r => r.status === "initiated").length;
    res.json({ message: "Bulk connect attempted", summary: { total, successful: ok, failed: total - ok }, results });
  } catch (e) {
    console.error("💥 start error:", e);
    res.status(500).json({ error: "Failed to start calls", details: e.message });
  }
});

// ── Bulk calling with document + persona (campaign)
router.post("/start-bulk-call", async (req, res) => {
  try {
    if (!validateEnvOr500(res)) return;

    const { docId, persona, dryRun = false } = req.body || {};
    const contacts = await Contact.find({}).lean();
    if (!contacts.length) return res.status(404).json({ msg: "No contacts to call." });

    if (dryRun) {
      return res.json({
        message: "Dry run completed",
        summary: { total: contacts.length, dryRun: true },
        contacts: contacts.slice(0, 5),
      });
    }

    const campaign = await Campaign.create({
      name: `bulk-call-${Date.now()}`,
      status: "running",
      aiPersona: persona || "You are a helpful Troika Tech voice assistant. Be concise.",
      greeting: "Hi! I'm your Troika Tech assistant. How can I help?",
      docIds: docId ? [docId] : [],
      totals: { queued: contacts.length },
    });

    const auth = `Basic ${Buffer.from(`${API_KEY}:${API_TOKEN}`).toString("base64")}`;
    const connectUrl = `https://api.exotel.com/v1/Accounts/${ACCOUNT_SID}/Calls/connect.json`;
    const results = [];

    for (const c of contacts) {
      try {
        const customer = digits(c.phoneNumber);
        if (!customer) { results.push({ contact: c.phoneNumber, status: "skipped" }); continue; }

        await CallLog.create({
          campaign: campaign._id,
          contact: c._id,
          customer,
          status: "initiating",
          aiPersona: campaign.aiPersona,
          greeting: campaign.greeting,
          docIds: campaign.docIds,
        });

        const params = new URLSearchParams();
        params.append("From", customer);
        params.append("CallerId", EXOPHONE);
        params.append("CallType", "trans");
        params.append("Url", FLOW_URL);
        params.append("Method", "POST");
        params.append("FallbackUrl", `${BASE_URL}${MOUNT_BASE}/fallback`);
        params.append("StatusCallback", `${BASE_URL}${MOUNT_BASE}/status-callback`);

        console.log("🔍 Exotel API Debug:", {
          connectUrl,
          customer,
          callerId: EXOPHONE,
          flowUrl: FLOW_URL,
          fallbackUrl: `${BASE_URL}${MOUNT_BASE}/fallback`,
          statusCallback: `${BASE_URL}${MOUNT_BASE}/status-callback`,
          params: Object.fromEntries(params),
        });

        const resp = await axios.post(connectUrl, params, {
          headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
          timeout: 30000,
        });
        const sid = resp.data?.Call?.Sid || resp.data?.sid;
        await CallLog.findOneAndUpdate({ customer, status: "initiating" }, { $set: { sid, status: "initiated" } });
        results.push({ contact: customer, status: "initiated", sid });
      } catch (e) {
        console.error("❌ connect error:", e.response?.data || e.message);
        results.push({ contact: c.phoneNumber, status: "failed", error: e.message });
      }
    }

    const total = results.length, ok = results.filter(r => r.status === "initiated").length;
    await Campaign.findByIdAndUpdate(campaign._id, { "totals.started": ok, "totals.failed": total - ok });

    res.json({
      message: "Bulk calling campaign started",
      campaignId: campaign._id,
      summary: { total, successful: ok, failed: total - ok },
      results,
    });
  } catch (e) {
    console.error("💥 start-bulk-call error:", e);
    res.status(500).json({ error: "Failed to start bulk calls", details: e.message });
  }
});

// ── Campaign bulk start with persona + docIds (tag/batch/IST window)
router.post("/campaigns/start", async (req, res) => {
  try {
    if (!validateEnvOr500(res)) return;
    const {
      name = `cmp-${Date.now()}`,
      tag,
      batchSize = 5,
      pauseMs = 2500,
      businessHours = "09:00-21:00",
      aiPersona = "You are a friendly Troika Tech voice assistant. Be concise.",
      greeting = "Hi! I’m your Troika Tech assistant. How can I help?",
      docIds = [],
    } = req.body || {};

    if (!withinIST(businessHours)) return res.status(400).json({ error: `Outside business hours (${businessHours} IST)` });

    const q = tag ? { tags: tag } : {};
    const contacts = await Contact.find(q).lean();
    if (!contacts.length) return res.status(404).json({ error: "No contacts for campaign" });

    const campaign = await Campaign.create({ name, status: "running", aiPersona, greeting, docIds, totals: { queued: contacts.length } });

    const url = `https://api.exotel.com/v1/Accounts/${ACCOUNT_SID}/Calls/connect.json`;
    const authHeader = `Basic ${Buffer.from(`${API_KEY}:${API_TOKEN}`).toString("base64")}`;

    const groups = chunk(contacts, batchSize);
    let started = 0, failed = 0;

    for (const group of groups) {
      await Promise.allSettled(group.map(async (c) => {
        try {
          const customer = digits(c.phoneNumber);
          if (!customer) throw new Error("invalid number");

          await CallLog.create({ campaign: campaign._id, contact: c._id, customer, status: "initiating", aiPersona, greeting, docIds });

          const params = new URLSearchParams();
          params.append("From", customer);
          params.append("CallerId", EXOPHONE);
          params.append("CallType", "trans");
          params.append("Url", FLOW_URL);
          params.append("Method", "POST");
          params.append("FallbackUrl", `${BASE_URL}${MOUNT_BASE}/fallback`);
          params.append("StatusCallback", `${BASE_URL}${MOUNT_BASE}/status-callback`);

          const resp = await axios.post(url, params, {
            headers: { Authorization: authHeader, "Content-Type": "application/x-www-form-urlencoded" },
            timeout: 30000,
          });
          const sid = resp.data?.Call?.Sid || resp.data?.sid;
          await CallLog.findOneAndUpdate({ campaign: campaign._id, customer, status: "initiating" }, { $set: { sid, status: "initiated" } });
          started++;
        } catch (e) { console.error("❌ dial error:", e.response?.data || e.message); failed++; }
      }));
      if (group !== groups[groups.length - 1]) await new Promise(r => setTimeout(r, pauseMs));
    }

    await Campaign.findByIdAndUpdate(campaign._id, { "totals.started": started, "totals.failed": failed });
    res.json({ message: "Campaign started", campaignId: campaign._id, totals: { queued: contacts.length, started, failed } });
  } catch (e) {
    console.error("💥 /campaigns/start:", e);
    res.status(500).json({ error: "Failed to start campaign", details: e.message });
  }
});

// ── AI IVR: greet → listen → AI answer → loop / agent handoff
// Some carriers probe with HEAD — reply 200 to avoid early hangups
router.head("/ai-ivr", (_req, res) => res.status(200).end());

router.all("/ai-ivr", async (req, res) => {
  try {
    // Merge GET + POST for convenience
    const all = { ...(req.query || {}), ...(req.body || {}) };
    const token = all.token || "";
    if (AI_TOKEN && token !== AI_TOKEN) {
      return xml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Auth failed.</Say><Hangup/></Response>`, "IVR-AUTH");
    }
    console.log("📥 IVR hit:", { method: req.method, q: req.query, b: req.body });

    const { SpeechResult, Digits, CallSid, From, To } = all;
    const said = (SpeechResult || "").trim();
    const digitsIn = (Digits || "").trim();
    const from = digits(From);
    const to = digits(To);

    // Retrieve persona/docIds from our CallLog or from query params
    let ctxLog = await CallLog.findOne({ sid: CallSid }).lean();
    if (!ctxLog) ctxLog = await CallLog.findOne({ customer: from }).sort({ createdAt: -1 }).lean();

    const persona = all.persona || ctxLog?.aiPersona || "You are a helpful Troika Tech voice assistant.";
    const greet = all.greet || ctxLog?.greeting || "Hello! I’m your assistant. How can I help?";
    const docIds = (all.docId ? [all.docId] : (ctxLog?.docIds || [])).filter(Boolean);

    // Build callback URL (escape for XML attribute)
    const actionUrl = buildUrl(`${BASE_URL}${MOUNT_BASE}/ai-ivr`, {
      token: AI_TOKEN || undefined,
      persona,
      greet,
      docId: docIds[0],
    });
    const actionAttr = xmlAttr(actionUrl);

    // First turn: greet and gather (Exotel-safe: no Twilio-only attributes)
    if (!said && !digitsIn) {
      const greetXml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(greet)}</Say>
  <Say>You can ask any question, then press any key to submit.</Say>
  <Gather action="${actionAttr}" method="POST" timeout="7" numDigits="1">
    <Say>I’m listening. Press any key when done speaking.</Say>
  </Gather>
  <Say>Sorry, I didn’t catch that. Goodbye.</Say>
  <Hangup/>
</Response>`;
      return xml(res, greetXml, "IVR-GREET");
    }

    // Build user text (prefer speech; if not, use a simple DTMF intent)
    let userText = said;
    if (!said && digitsIn) {
      userText =
        digitsIn === "1" ? "I want to talk about sales" :
        digitsIn === "2" ? "I need technical support" :
        digitsIn === "3" ? "I have a billing question" :
        `Pressed ${digitsIn}`;
    }

    // Agent handoff intent
    if (/\b(agent|human|representative|executive|talk to (someone|agent)|customer care)\b/i.test(userText)) {
      const dial = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Connecting you to our agent now.</Say>
  <Dial callerId="${EXOPHONE}" timeout="25">
    <Number>${AGENT_DEFAULT}</Number>
  </Dial>
</Response>`;
      return xml(res, dial, "IVR-DIAL");
    }

    // AI answer (persona + RAG docIds), guard by timeout
    let aiReply;
    try {
      aiReply = await Promise.race([
        getAiResponse(userText, { callSid: CallSid, from, to, persona, docIds }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("AI timeout")), 4500)),
      ]);
    } catch {
      aiReply = "Let me connect you to our agent for quicker help.";
    }

    if (/connect you to our agent/i.test(aiReply)) {
      const dial = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(aiReply)}</Say>
  <Dial callerId="${EXOPHONE}" timeout="25">
    <Number>${AGENT_DEFAULT}</Number>
  </Dial>
</Response>`;
      return xml(res, dial, "IVR-AI-DIAL");
    }

    if (/\b(bye|goodbye|quit|exit|end call|nothing else)\b/i.test(aiReply)) {
      const end = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(aiReply)}</Say>
  <Hangup/>
</Response>`;
      return xml(res, end, "IVR-END");
    }

    const loop = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(aiReply)}</Say>
  <Gather action="${actionAttr}" method="POST" timeout="7" numDigits="1">
    <Say>You can ask another question, then press any key.</Say>
  </Gather>
  <Say>Okay, I will end the call now. Goodbye.</Say>
  <Hangup/>
</Response>`;
    return xml(res, loop, "IVR-LOOP");
  } catch (e) {
    console.error("💥 /ai-ivr:", e);
    return xml(res, `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, I’m having trouble.</Say><Hangup/></Response>`, "IVR-ERR");
  }
});

module.exports = router;
