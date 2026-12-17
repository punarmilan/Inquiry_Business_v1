const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 60,
    },
    icon: {
      type: String,
      trim: true,
      default: '',
    },
    groupKey: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      enum: ['labor', 'skilled-workers', 'professional', 'home-services'],
      default: 'labor',
      index: true,
    },
    groupName: {
      type: String,
      required: true,
      trim: true,
      enum: ['Labor', 'Skilled Workers', 'Professional', 'Home Services'],
      default: 'Labor',
    },
    color: {
      type: String,
      trim: true,
      default: '',
    },
    kycDocumentLabel: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

categorySchema.plugin(require('../services/cacheService').catalogs.plugin, 'categories');

module.exports = mongoose.model('Category', categorySchema);
