const mongoose = require('mongoose');
const Batch = require('./models/Batch');
const Order = require('./models/Order');

async function placeOrder({
  distributorId,
  product,
  grade,
  qtyKg,
  deliveryDate,
  allowPartial = false,
}) {
  // ✅ FIX 7: Strict Input Validation
  if (!distributorId) {
    throw new Error('distributorId is required');
  }
  if (!product) {
    throw new Error('product is required');
  }
  if (typeof qtyKg !== 'number' || !Number.isFinite(qtyKg) || qtyKg <= 0) {
    throw new Error('qtyKg must be a positive number');
  }

  const parsedDeliveryDate = new Date(deliveryDate);
  if (Number.isNaN(parsedDeliveryDate.getTime())) {
    throw new Error('Valid deliveryDate is required');
  }

  // Float rounding error se bachne ke liye grams ko integer mein round kiya
  let neededGrams = Math.round(qtyKg * 1000);
  const now = new Date();

  // ✅ FIX 2: MongoDB Transaction (Atomicity & Rollback ke liye)
  // Note: Transactions ke liye MongoDB Replica Set hona zaroori hai
  const session = await mongoose.startSession();
  try {
    let createdOrder = null;

    await session.withTransaction(async () => {
      // ✅ FIX 5 & 8:
      // - .populate('product') taaki batch.product.basePricePerKg mile
      // - .sort({ expiresAt: 1, harvestedAt: 1 }) -> FEFO (First Expired, First Out)
      const batches = await Batch.find({
        product,
        grade,
        expiresAt: { $gte: parsedDeliveryDate },
        remainingGrams: { $gt: 0 },
      })
        .populate('product')
        .sort({ expiresAt: 1, harvestedAt: 1 })
        .session(session);

      const lines = [];
      let totalPaise = 0; // ✅ FIX 6: Saari calculation integer (paise/cents) mein hogi

      // ✅ FIX 1 & 4: forEach ki jagah for...of loop taaki await sahi se kaam kare
      for (const batch of batches) {
        if (neededGrams <= 0) break;

        if (!batch.product || typeof batch.product.basePricePerKg !== 'number') {
          throw new Error(`Missing basePricePerKg for product in batch ${batch._id}`);
        }

        const takeGrams = Math.min(batch.remainingGrams, neededGrams);

        // ✅ FIX 2 (Race Condition Guard): Atomic conditional update
        // Sirf tabhi stock minus hoga jab DB mein abhi bhi kam se kam 'takeGrams' stock bacha ho
        const updatedBatch = await Batch.findOneAndUpdate(
          {
            _id: batch._id,
            remainingGrams: { $gte: takeGrams },
          },
          { $inc: { remainingGrams: -takeGrams } },
          { new: true, session }
        );

        // Agar kisi aur user ne beech mein yeh batch khareed liya ho, toh next batch par jayein
        if (!updatedBatch) {
          continue;
        }

        const linePricePaise = priceForInPaise(batch, takeGrams, now);

        lines.push({
          batchId: batch._id,
          grams: takeGrams,
          price: linePricePaise / 100, // Rupees/Dollars mein convert karke store kiya
        });

        totalPaise += linePricePaise;
        neededGrams -= takeGrams;
      }

      // Check: Poora stock nahi mila aur partial allowed nahi hai
      if (neededGrams > 0 && !allowPartial) {
        throw new Error('Insufficient stock'); // Transaction automatic rollback ho jayegi
      }

      // ✅ FIX 9: allowPartial: true hone par empty order (lines: []) na bane
      if (lines.length === 0) {
        throw new Error('No stock available');
      }

      // ✅ FIX 3: 15 minutes in milliseconds (15 * 60 * 1000)
      const reservedUntil = new Date(now.getTime() + 15 * 60 * 1000);

      const [order] = await Order.create(
        [
          {
            distributorId,
            lines,
            total: totalPaise / 100,
            status: 'RESERVED',
            reservedUntil,
          },
        ],
        { session }
      );

      createdOrder = order;
    });

    return createdOrder;
  } finally {
    await session.endSession();
  }
}

// ✅ FIX 6: Exact integer (paise/cents) mein price calculation
function priceForInPaise(batch, grams, now = new Date()) {
  const perKgPaise = Math.round(batch.product.basePricePerKg * 100);
  let pricePaise = (grams * perKgPaise) / 1000;

  // Grade 'B' par 15% discount
  if (batch.grade === 'B') {
    pricePaise = pricePaise * 0.85;
  }

  // Expiry mein 24 ghante se kam bache hon toh 20% extra discount
  const hoursLeft = (batch.expiresAt.getTime() - now.getTime()) / (60 * 60 * 1000);
  if (hoursLeft < 24) {
    pricePaise = pricePaise * 0.8;
  }

  return Math.round(pricePaise);
}

module.exports = { placeOrder };