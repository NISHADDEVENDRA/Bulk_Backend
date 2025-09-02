const mongoose = require('mongoose');

const DocChunkSchema = new mongoose.Schema({
  doc: { type: mongoose.Schema.Types.ObjectId, ref: "Doc", index: true },
  idx: Number,
  text: String,
  vector: { type: [Number], default: [] }
}, { timestamps: true });

// Unique index for doc + idx combination
DocChunkSchema.index({ doc: 1, idx: 1 }, { unique: true });

// Note: Vector search index will be created in MongoDB Atlas with this configuration:
// {
//   "fields": [
//     {
//       "numDimensions": 1536,
//       "path": "vector",
//       "similarity": "cosine",
//       "type": "vector"
//     },
//     {
//       "path": "doc",
//       "type": "filter"
//     }
//   ]
// }

module.exports = mongoose.model('DocChunk', DocChunkSchema);