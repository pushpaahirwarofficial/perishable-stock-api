const express = require('express');
const batchesRouter = require('./routes/batches');
const ordersRouter = require('./routes/orders');
const reconcileRouter = require('./routes/reconcile');

const app = express();
app.use(express.json());

app.use('/batches', batchesRouter);
app.use('/orders', ordersRouter);
app.use('/reconcile', reconcileRouter);

module.exports = app;