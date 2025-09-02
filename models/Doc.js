const mongoose = require('mongoose');

const DocSchema = new mongoose.Schema({
  title: { type: String, required: true },
  filename: String,
  mimeType: String,
  size: Number,
  pages: Number,
  persona: String, // Add persona field for AI behavior configuration
}, { timestamps: true });

module.exports = mongoose.model('Doc', DocSchema);