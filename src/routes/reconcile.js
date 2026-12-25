const express = require('express');
const Batch = require('../models/Batch');
const LedgerEntry = require('../models/LedgerEntry');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const ledgerTotals = await LedgerEntry.aggregate([
      {
        $group: {
          _id: '$batchId',
          ledgerGrams: { $sum: '$deltaGrams' },
        },
      },
    ]);

    const ledgerMap = new Map(ledgerTotals.map((row) => [row._id.toString(), row.ledgerGrams]));
    const batches = await Batch.find({}, { remainingGrams: 1 }).lean();

    const mismatches = [];
    for (const batch of batches) {
      const id = batch._id.toString();
      const expected = ledgerMap.has(id) ? ledgerMap.get(id) : 0;
      if (batch.remainingGrams !== expected) {
        mismatches.push({
          batchId: id,
          batchRemainingGrams: batch.remainingGrams,
          ledgerGrams: expected,
          diffGrams: batch.remainingGrams - expected,
        });
      }
    }

    return res.status(200).json({
      checkedBatches: batches.length,
      mismatchCount: mismatches.length,
      mismatches,
    });
  } catch (err) {
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

module.exports = router;