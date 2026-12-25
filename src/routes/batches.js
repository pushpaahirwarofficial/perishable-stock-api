const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const Batch = require('../models/Batch');
const LedgerEntry = require('../models/LedgerEntry');
const { computeExpiresAt } = require('../services/dateUtils');

const router = express.Router();

const createBatchSchema = z.object({
  product: z.enum(['oyster', 'button', 'dried']),
  grade: z.enum(['A', 'B']),
  grams: z.number().int().positive(),
  harvestedAt: z.string().min(1),
});

router.post('/', async (req, res) => {
  const parsed = createBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
  }

  const { product, grade, grams, harvestedAt } = parsed.data;
  let expiresAt;
  try {
    expiresAt = computeExpiresAt(product, harvestedAt);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const session = await mongoose.startSession();
  try {
    let createdBatch;
    await session.withTransaction(async () => {
      const [batch] = await Batch.create(
        [
          {
            product,
            grade,
            initialGrams: grams,
            remainingGrams: grams,
            harvestedAt: new Date(harvestedAt),
            expiresAt,
          },
        ],
        { session }
      );

      await LedgerEntry.create(
        [
          {
            batchId: batch._id,
            type: 'ADDED',
            deltaGrams: grams,
          },
        ],
        { session }
      );

      createdBatch = batch;
    });

    return res.status(201).json({
      batchId: createdBatch._id.toString(),
      product: createdBatch.product,
      grade: createdBatch.grade,
      grams: createdBatch.initialGrams,
      remainingGrams: createdBatch.remainingGrams,
      harvestedAt: createdBatch.harvestedAt.toISOString(),
      expiresAt: createdBatch.expiresAt.toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  } finally {
    await session.endSession();
  }
});

module.exports = router;