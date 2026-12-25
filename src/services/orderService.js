const crypto = require('crypto');
const mongoose = require('mongoose');
const Batch = require('../models/Batch');
const Order = require('../models/Order');
const LedgerEntry = require('../models/LedgerEntry');
const IdempotencyKey = require('../models/IdempotencyKey');
const { getEndOfDeliveryDayIST } = require('./dateUtils');
const { calculateLineAmountPaise } = require('./pricingService');

const RESERVATION_MS = 15 * 60 * 1000;

function hashRequestBody(body) {
  return crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

class AppError extends Error {
  constructor(statusCode, code, message) {
    super(message || code);
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function createOrder({ distributorId, idempotencyKey, body }) {
  const { product, grade, grams, deliveryDate, allowPartial } = body;
  const requestHash = hashRequestBody({ product, grade, grams, deliveryDate, allowPartial });

  // Idempotency check
  const existingKey = await IdempotencyKey.findOne({ distributorId, key: idempotencyKey });
  if (existingKey) {
    if (existingKey.requestHash !== requestHash) {
      throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED');
    }
    return { statusCode: existingKey.statusCode, data: existingKey.responseBody };
  }

  const endOfDeliveryDay = getEndOfDeliveryDayIST(deliveryDate);
  const now = new Date();
  const session = await mongoose.startSession();

  try {
    let result = null;

    await session.withTransaction(async () => {
      // Double-check idempotency inside transaction
      const txKey = await IdempotencyKey.findOne({ distributorId, key: idempotencyKey }).session(session);
      if (txKey) {
        if (txKey.requestHash !== requestHash) {
          throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED');
        }
        result = { statusCode: txKey.statusCode, data: txKey.responseBody };
        return;
      }

      // FEFO: sabse pehle expire hone wale valid batches (Grade A & B kabhi mix nahi honge)
      const batches = await Batch.find({
        product,
        grade,
        expiresAt: { $gte: endOfDeliveryDay },
        remainingGrams: { $gt: 0 },
      })
        .sort({ expiresAt: 1, harvestedAt: 1 })
        .session(session);

      let neededGrams = grams;
      const lines = [];
      let totalPaise = 0;

      for (const batch of batches) {
        if (neededGrams <= 0) break;

        const takeGrams = Math.min(batch.remainingGrams, neededGrams);

        // Atomic conditional update (prevents overselling)
        const updatedBatch = await Batch.findOneAndUpdate(
          { _id: batch._id, remainingGrams: { $gte: takeGrams } },
          { $inc: { remainingGrams: -takeGrams } },
          { new: true, session }
        );

        if (!updatedBatch) continue;

        const amountPaise = calculateLineAmountPaise({
          product,
          grade,
          grams: takeGrams,
          expiresAt: batch.expiresAt,
          distributorId,
          now,
        });

        lines.push({ batchId: batch._id, grams: takeGrams, amountPaise });
        totalPaise += amountPaise;
        neededGrams -= takeGrams;
      }

      if (neededGrams > 0 && !allowPartial) {
        throw new AppError(409, 'INSUFFICIENT_STOCK');
      }

      if (lines.length === 0) {
        throw new AppError(409, 'INSUFFICIENT_STOCK');
      }

      const reservedUntil = new Date(now.getTime() + RESERVATION_MS);

      const [order] = await Order.create(
        [
          {
            distributorId,
            product,
            grade,
            requestedGrams: grams,
            deliveryDate,
            lines,
            totalPaise,
            shortfallGrams: neededGrams,
            status: 'RESERVED',
            reservedUntil,
          },
        ],
        { session }
      );

      // Immutable Ledger entries (RESERVED = negative delta)
      const ledgerDocs = lines.map((line) => ({
        batchId: line.batchId,
        orderId: order._id,
        type: 'RESERVED',
        deltaGrams: -line.grams,
      }));
      await LedgerEntry.insertMany(ledgerDocs, { session });

      const responseBody = {
        orderId: order._id.toString(),
        status: order.status,
        reservedUntil: order.reservedUntil.toISOString(),
        lines: order.lines.map((l) => ({
          batchId: l.batchId.toString(),
          grams: l.grams,
          amountPaise: l.amountPaise,
        })),
        totalPaise: order.totalPaise,
        shortfallGrams: order.shortfallGrams,
      };

      await IdempotencyKey.create(
        [
          {
            key: idempotencyKey,
            distributorId,
            requestHash,
            statusCode: 201,
            responseBody,
          },
        ],
        { session }
      );

      result = { statusCode: 201, data: responseBody };
    });

    return result;
  } finally {
    await session.endSession();
  }
}

async function releaseOrderIfExpired(orderId, session) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: 'RESERVED', reservedUntil: { $lte: new Date() } },
    { $set: { status: 'EXPIRED' } },
    { new: true, session }
  );

  if (!order) return false;

  for (const line of order.lines) {
    await Batch.updateOne(
      { _id: line.batchId },
      { $inc: { remainingGrams: line.grams } },
      { session }
    );
    await LedgerEntry.create(
      [
        {
          batchId: line.batchId,
          orderId: order._id,
          type: 'RELEASED',
          deltaGrams: line.grams,
        },
      ],
      { session }
    );
  }
  return true;
}

async function confirmOrder(orderId) {
  if (!mongoose.Types.ObjectId.isValid(orderId)) {
    throw new AppError(400, 'INVALID_ORDER_ID');
  }

  const session = await mongoose.startSession();
  try {
    let response = null;

    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND');
      }

      if (order.status === 'CONFIRMED') {
        response = { orderId: order._id.toString(), status: 'CONFIRMED' };
        return;
      }

      if (order.status === 'EXPIRED' || order.reservedUntil <= new Date()) {
        if (order.status === 'RESERVED') {
          await releaseOrderIfExpired(order._id, session);
        }
        throw new AppError(410, 'RESERVATION_EXPIRED');
      }

      order.status = 'CONFIRMED';
      await order.save({ session });

      const confirmLedger = order.lines.map((line) => ({
        batchId: line.batchId,
        orderId: order._id,
        type: 'CONFIRMED',
        deltaGrams: 0,
      }));
      await LedgerEntry.insertMany(confirmLedger, { session });

      response = { orderId: order._id.toString(), status: 'CONFIRMED' };
    });

    return response;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  AppError,
  createOrder,
  confirmOrder,
  releaseOrderIfExpired,
};