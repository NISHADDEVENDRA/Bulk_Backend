const mongoose = require('mongoose');

const CampaignSchema = new mongoose.Schema({
  name: { type: String, required: true, index: true },
  status: { type: String, enum: ["running","paused","stopped","completed"], default: "running" },
  aiPersona: String,
  greeting: String,
  docIds:   [{ type: mongoose.Schema.Types.ObjectId, ref: "Doc" }],
  totals: {
    queued:   { type: Number, default: 0 },
    started:  { type: Number, default: 0 },
    failed:   { type: Number, default: 0 }
  }
}, { timestamps:true });

module.exports = mongoose.model('Campaign', CampaignSchema);