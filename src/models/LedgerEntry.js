const mongoose = require('mongoose');

const ledgerEntrySchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    type: {
      type: String,
      enum: ['ADDED', 'RESERVED', 'RELEASED', 'CONFIRMED'],
      required: true,
    },
    // ADDED / RELEASED = positive (+grams), RESERVED = negative (-grams), CONFIRMED = 0 (audit entry)
    deltaGrams: {
      type: Number,
      required: true,
      validate: Number.isInteger,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  { versionKey: false }
);

// Update aur delete block karne ke liye (Immutability guard)
ledgerEntrySchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('LedgerEntry is append-only and cannot be modified or deleted');
});

module.exports = mongoose.model('LedgerEntry', ledgerEntrySchema);