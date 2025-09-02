const axios = require('axios');
const DocChunk = require('../models/DocChunk');
const Doc = require('../models/Doc');

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const CHAT_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const EMB_MODEL  = process.env.OPENAI_EMBED_MODEL || 'text-embedding-3-small';

async function embed(text) {
  try {
    const resp = await axios.post('https://api.openai.com/v1/embeddings', {
      input: text, model: EMB_MODEL
    }, { headers: { Authorization: `Bearer ${OPENAI_API_KEY}` } });
    return resp.data.data[0].embedding;
  } catch (error) {
    console.error('Embedding error:', error);
    throw new Error('Failed to generate embedding');
  }
}

// Fallback cosine similarity function (kept for compatibility)
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i] || 0;
    dot += x * y; na += x * x; nb += y * y;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-8);
}

async function retrieve(query, docIds, k = 6) {
  try {
    const qvec = await embed(query);
    const match = {};
    
    if (Array.isArray(docIds) && docIds.length) {
      match.doc = { $in: docIds };
    }

    // Use MongoDB's $vectorSearch aggregation for fast vector similarity search
    const chunks = await DocChunk.aggregate([
      { $match: match },
      {
        $vectorSearch: {
          queryVector: qvec,
          path: "vector",
          numCandidates: k * 10, // Get more candidates for better results
          limit: k,
          index: "vector_search_index"
        }
      },
      { 
        $project: { 
          text: 1, 
          score: { $meta: "vectorSearchScore" },
          doc: 1,
          idx: 1
        } 
      }
    ]);

    // If vector search fails, fall back to client-side search
    if (!chunks || chunks.length === 0) {
      console.log('Vector search returned no results, falling back to client-side search');
      return await fallbackRetrieve(query, docIds, k);
    }

    return chunks;
  } catch (error) {
    console.error('Vector search error, falling back to client-side search:', error);
    return await fallbackRetrieve(query, docIds, k);
  }
}

// Fallback function for when vector search is not available
async function fallbackRetrieve(query, docIds, k = 6) {
  try {
    const qvec = await embed(query);
    const match = {};
    if (Array.isArray(docIds) && docIds.length) match.doc = { $in: docIds };
    
    const chunks = await DocChunk.find(match).lean().limit(4000);
    const scored = chunks.map(c => ({ ...c, score: cosine(qvec, c.vector || []) }));
    scored.sort((x, y) => y.score - x.score);
    return scored.slice(0, k);
  } catch (error) {
    console.error('Fallback retrieval error:', error);
    return [];
  }
}

async function getAiResponse(userText, ctx = {}) {
  try {
    let persona = ctx.persona || 'You are a helpful voice assistant for Troika Tech. Answer briefly and clearly.';
    const docIds = ctx.docIds || [];
    
    // Try to get persona from the first document if available
    if (docIds.length > 0) {
      try {
        const doc = await Doc.findById(docIds[0]).lean();
        if (doc && doc.persona) {
          persona = doc.persona;
        }
      } catch (error) {
        console.error('Error fetching document persona:', error);
        // Continue with default persona if document fetch fails
      }
    }
    
    const top = await retrieve(userText, docIds, 6);
    const context = top.map(t => t.text).join('\n---\n');

    const messages = [
      { role: 'system', content: persona + '\nIf you are not sure, say you will connect to a human.' },
      { role: 'system', content: 'Use the following knowledge if relevant:\n' + context },
      { role: 'user', content: userText }
    ];

    const resp = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      { model: CHAT_MODEL, messages, temperature: 0.3, max_tokens: 220 },
      { headers: { Authorization: `Bearer ${OPENAI_API_KEY}` } }
    );

    return resp.data.choices?.[0]?.message?.content?.trim() || 'Sorry, I did not catch that.';
  } catch (error) {
    console.error('AI response error:', error);
    return 'Let me connect you to our agent for quicker help.';
  }
}

module.exports = { getAiResponse, embed };