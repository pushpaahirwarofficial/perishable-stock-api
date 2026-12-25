const express = require('express');
const { z } = require('zod');
const { createOrder, confirmOrder } = require('../services/orderService');

const router = express.Router();

const createOrderSchema = z.object({
  product: z.enum(['oyster', 'button', 'dried']),
  grade: z.enum(['A', 'B']),
  grams: z.number().int().positive(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allowPartial: z.boolean().default(false),
});

router.post('/', async (req, res) => {
  const distributorId = req.header('X-Distributor-Id');
  const idempotencyKey = req.header('Idempotency-Key');

  if (!distributorId || !idempotencyKey) {
    return res.status(400).json({ error: 'MISSING_REQUIRED_HEADERS' });
  }

  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
  }

  try {
    const result = await createOrder({
      distributorId,
      idempotencyKey,
      body: parsed.data,
    });
    return res.status(result.statusCode).json(result.data);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.code });
    }
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

router.post('/:id/confirm', async (req, res) => {
  try {
    const result = await confirmOrder(req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.code });
    }
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

module.exports = router;