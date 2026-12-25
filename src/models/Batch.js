const mongoose = require('mongoose');

const batchSchema = new mongoose.Schema(
  {
    product: {
      type: String,
      enum: ['oyster', 'button', 'dried'],
      required: true,
    },
    grade: {
      type: String,
      enum: ['A', 'B'],
      required: true,
    },
    initialGrams: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    remainingGrams: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    harvestedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// FEFO allocation query ko fast banane ke liye index
batchSchema.index({ product: 1, grade: 1, expiresAt: 1, remainingGrams: 1 });

module.exports = mongoose.model('Batch', batchSchema);