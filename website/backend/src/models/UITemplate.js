const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 300 },
  category: { type: String, enum: ['festival', 'sale', 'seasonal', 'minimal', 'luxury', 'custom'], default: 'custom' },
  accentColor: { type: String, default: '#118F91', match: /^#[0-9a-f]{6}$/i },
  previewGradient: { type: [String], default: ['#062126', '#117477'] },
  emoji: { type: String, default: '✨', maxlength: 16 },
  badge: { type: String, default: 'Custom', maxlength: 24 },
  studio: { type: mongoose.Schema.Types.Mixed, required: true },
  feedColors: { type: mongoose.Schema.Types.Mixed, default: {} },
  archived: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true },
}, { timestamps: true, collection: 'uitemplates', strict: 'throw' });

schema.index({ archived: 1, createdAt: -1 });
module.exports = mongoose.model('UITemplate', schema);
