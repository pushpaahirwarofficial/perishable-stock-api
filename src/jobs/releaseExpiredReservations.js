const mongoose = require('mongoose');
const Order = require('../models/Order');
const { releaseOrderIfExpired } = require('../services/orderService');

async function releaseExpiredReservations() {
  const expiredOrders = await Order.find(
    { status: 'RESERVED', reservedUntil: { $lte: new Date() } },
    { _id: 1 }
  ).lean();

  for (const ord of expiredOrders) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await releaseOrderIfExpired(ord._id, session);
      });
    } catch (err) {
      console.error(`Failed to release expired order ${ord._id}:`, err.message);
    } finally {
      await session.endSession();
    }
  }
}

function startExpiryWorker(intervalMs = 30 * 1000) {
  // Startup par turant ek baar chalao (restart-safe)
  releaseExpiredReservations().catch((err) => console.error('Initial expiry sweep error:', err.message));
  return setInterval(() => {
    releaseExpiredReservations().catch((err) => console.error('Expiry sweep error:', err.message));
  }, intervalMs);
}

module.exports = { releaseExpiredReservations, startExpiryWorker };