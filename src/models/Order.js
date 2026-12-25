const mongoose = require('mongoose');

const orderLineSchema = new mongoose.Schema(
  {
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Batch',
      required: true,
    },
    grams: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    distributorId: {
      type: String,
      required: true,
      index: true,
    },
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
    requestedGrams: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    deliveryDate: {
      type: String, // "YYYY-MM-DD" (IST calendar date)
      required: true,
    },
    lines: {
      type: [orderLineSchema],
      default: [],
    },
    totalPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    shortfallGrams: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
    status: {
      type: String,
      enum: ['RESERVED', 'CONFIRMED', 'EXPIRED'],
      default: 'RESERVED',
      index: true,
    },
    reservedUntil: {
      type: Date,
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);