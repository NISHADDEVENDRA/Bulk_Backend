const mongoose = require('mongoose');

const UtteranceSchema = new mongoose.Schema({
  role: { type: String, enum: ["system","user","assistant"], required: true },
  text: { type: String, required: true },
  at:   { type: Date, default: Date.now }
}, { _id: false });

const CallLogSchema = new mongoose.Schema({
  campaign: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign" },
  contact:  { type: mongoose.Schema.Types.ObjectId, ref: "Contact" },
  sid:      { type: String, index: true },
  customer: { type: String }, // 91XXXXXXXXXX
  status:   { type: String },
  from:     String,
  to:       String,
  duration: Number,
  leg1:     { status: String, reason: String },
  leg2:     { status: String, reason: String },
  recordingUrl: String,
  aiPersona: String,
  greeting: String,
  docIds:   [{ type: mongoose.Schema.Types.ObjectId, ref: "Doc" }],
  transcript: [UtteranceSchema],
  startTime: Date,
  endTime:   Date,
}, { timestamps: true });

module.exports = mongoose.model('CallLog', CallLogSchema);