const express = require('express');
const multer = require('multer');
const pdfParse = require('pdf-parse');
const Doc = require('../models/Doc');
const DocChunk = require('../models/DocChunk');
const { embed } = require('../services/aiService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function chunkText(text, size = 900, overlap = 150) {
  const parts = [];
  let i = 0;
  while (i < text.length) {
    const end = Math.min(text.length, i + size);
    parts.push(text.slice(i, end));
    i += size - overlap;
  }
  return parts;
}

router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file provided' });
    if (req.file.mimetype !== 'application/pdf') return res.status(400).json({ error: 'Only PDF supported' });

    const parsed = await pdfParse(req.file.buffer);
    const text = (parsed.text || '').replace(/\s+$/g, '').trim();
    if (!text) return res.status(400).json({ error: 'Empty PDF text' });

    const doc = await Doc.create({
      title: req.body.title || req.file.originalname,
      filename: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      pages: parsed.numpages || undefined,
      persona: req.body.persona || undefined // Store persona from request body
    });

    const chunks = chunkText(text, 900, 150);
    let idx = 0;
    for (const ch of chunks) {
      try {
        const vec = await embed(ch);
        await DocChunk.create({ doc: doc._id, idx: idx++, text: ch, vector: vec });
      } catch (embedError) {
        console.error('Embedding error for chunk:', embedError);
        // Continue with other chunks even if one fails
      }
    }

    res.json({ message: 'Indexed', docId: doc._id, chunks: chunks.length });
  } catch (e) {
    console.error('upload/index error', e);
    res.status(500).json({ error: 'Failed to index PDF', details: e.message });
  }
});

router.get('/', async (_req, res) => {
  try {
    const docs = await Doc.find().sort({ createdAt: -1 }).lean();
    res.json(docs.map(d => ({ id: d._id, title: d.title, pages: d.pages, persona: d.persona, createdAt: d.createdAt })));
  } catch (error) {
    console.error('Error fetching docs:', error);
    res.status(500).json({ error: 'Failed to fetch documents' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const doc = await Doc.findById(req.params.id).lean();
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json({ id: doc._id, title: doc.title, pages: doc.pages, persona: doc.persona, createdAt: doc.createdAt });
  } catch (error) {
    console.error('Error fetching doc:', error);
    res.status(500).json({ error: 'Failed to fetch document' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    // Delete document chunks first
    await DocChunk.deleteMany({ doc: req.params.id });
    // Then delete the document
    const doc = await Doc.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json({ message: 'Document deleted successfully' });
  } catch (error) {
    console.error('Error deleting doc:', error);
    res.status(500).json({ error: 'Failed to delete document' });
  }
});

module.exports = router;