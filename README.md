# Perishable Stock & Order Allocation API

A Node.js, Express, and MongoDB (Atlas Replica Set) API for managing perishable stock batches, FEFO (First-Expired, First-Out) order allocation, idempotency, immutable ledger accounting, and concurrency-safe transactions.

## Features
- **Part A (`REVIEW.md`):** Code review documenting 9 critical bugs in the legacy `orderService.js` (including `forEach` async/await issues, race conditions, missing `.populate('product')`, incorrect `reservedUntil` calculation, and FIFO vs. FEFO sorting).
- **FEFO Allocation & Transactions:** Uses MongoDB transactions (`session.withTransaction`) with atomic updates to prevent overselling under concurrent load.
- **Immutable Ledger & Reconciliation:** Append-only `LedgerEntry` tracking with a `GET /reconcile` endpoint to verify ledger integrity against batch stock.
- **Idempotency:** Safe request retries using `IdempotencyKey`.
- **IST Delivery & Pricing Rules:** Enforces shelf-life rules, IST end-of-day cutoffs, and a 25% maximum stacked discount cap.

## Prerequisites
- Node.js (v18+ recommended)
- MongoDB Atlas cluster or local MongoDB **Replica Set** (required for transactions)

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file in the root directory:
   ```env
   PORT=3000
   MONGO_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/perishable_stock?retryWrites=true&w=majority
   ```

3. Start the server:
   ```bash
   node server.js
   ```

## Verification & Testing

### 1. Unit Tests (Jest)
Verify date/IST delivery rules, shelf life, and pricing/discount cap logic:
```bash
npx jest
```
**Result:** 6/6 tests passing.

### 2. Concurrency / Race-Condition Test
With the server running in one terminal, execute in another terminal:
```bash
node scripts/race.js
```
Sends 50 parallel 1 kg order requests against a 10 kg batch.
**Result:** `Succeeded (201): 10`, `Insufficient stock (409): 40`, `Total allocated: 10000g (10 kg)` — `PASS: No overselling detected.`

### 3. Ledger Reconciliation
With the server running, hit:
```text
GET http://localhost:3000/reconcile
```
**Result:** `{"checkedBatches":1,"mismatchCount":0,"mismatches":[]}`