Part A

# Code Review – `orderService.js`

Below are the issues found in `placeOrder` and `priceFor`, prioritized by production impact.

---

### 1. Using `async/await` inside `Array.prototype.forEach`
* **Severity:** High
* **What is wrong:** `batches.forEach(async (b) => { ... })` does not wait for the returned promises to resolve before continuing execution.
* **What will actually happen in production:** The function proceeds to `if (needed > 0 && !allowPartial)`, `lines.reduce(...)`, and `Order.create(...)` before any batch save finishes. Orders will frequently fail with false `"Insufficient stock"` errors or be created with `lines: []` and `total: 0` while stock is mutated asynchronously in the background.
* **Fix:** Replace `forEach` with a sequential `for (const b of batches)` loop so each `await` completes in order before checking stock and creating the order.

---

### 2. Race Condition & Missing Transaction / Atomicity
* **Severity:** High
* **What is wrong:** Batches are read via `Batch.find()`, modified in memory, and written back using `b.save()` with no database transaction or atomic conditional update.
* **What will actually happen in production:**
  * Two concurrent orders can read the same `remainingGrams` and oversell the same batch.
  * If a later step throws (`Insufficient stock` or `Order.create` fails), previously saved batch deductions are not rolled back, permanently losing inventory.
* **Fix:** Wrap the read-deduct-create flow inside a MongoDB transaction (`session.withTransaction`) and perform atomic conditional updates with `Batch.findOneAndUpdate({ _id: b._id, remainingGrams: { $gte: takeGrams } }, { $inc: { remainingGrams: -takeGrams } }, { new: true, session })`.

---

### 3. `reservedUntil` Missing Milliseconds Multiplier
* **Severity:** High
* **What is wrong:** `reservedUntil: Date.now() + 15 * 60` adds 900 milliseconds instead of 15 minutes (`Date.now()` returns milliseconds, not seconds).
* **What will actually happen in production:** Orders expire after **0.9 seconds** instead of 15 minutes. Any expiry/cleanup worker will release reserved stock almost immediately.
* **Fix:** Use `new Date(now.getTime() + 15 * 60 * 1000)` to reserve for 15 minutes.

---

### 4. `needed` Decremented After `await b.save()`
* **Severity:** High
* **What is wrong:** `needed -= take` happens after `await b.save()`. Combined with the `forEach` async issue, multiple iterations read the stale `needed` value simultaneously.
* **What will actually happen in production:** Multiple batches can each deduct the full requested quantity, severely over-allocating stock for a single order.
* **Fix:** Use a sequential `for...of` loop and ensure `neededGrams` is only updated after each atomic batch update succeeds inside the transaction.

---

### 5. Missing `.populate('product')` for `basePricePerKg`
* **Severity:** High
* **What is wrong:** `priceFor()` reads `batch.product.basePricePerKg`, but `Batch.find()` does not call `.populate('product')`.
* **What will actually happen in production:** If `product` is stored as an ObjectId reference, `batch.product.basePricePerKg` will be `undefined`, making `price` evaluate to `NaN` and breaking billing/order creation.
* **Fix:** Add `.populate('product')` to the `Batch.find()` query (or fetch the product pricing separately) and validate that `basePricePerKg` is a valid number before calculating prices.

---

### 6. Floating-Point Precision Issues (Money & Weight)
* **Severity:** Medium
* **What is wrong:** Both `let needed = qtyKg * 1000` and `let price = (grams / 1000) * perKg` rely on standard JavaScript floating-point arithmetic, rounded only at the end with `Math.round(price * 100) / 100`.
* **What will actually happen in production:** Values like `1.15 * 1000` (`1149.9999999999998`) or summing multiple rounded/unrounded line prices can introduce 1-cent/paisa billing discrepancies and fractional gram bugs.
* **Fix:** Convert weight to integer grams using `Math.round(qtyKg * 1000)` and perform all currency calculations in integer minor units (paise/cents), converting back only when returning/displaying.

---

### 7. Missing Input Validation & Timezone Edge Case
* **Severity:** Medium
* **What is wrong:** `distributorId`, `product`, `qtyKg`, and `deliveryDate` are never validated.
* **What will actually happen in production:** Negative or zero `qtyKg` can corrupt stock or create bogus orders; invalid dates produce `Invalid Date` queries; past `deliveryDate` values can allocate already expired batches. Local vs UTC parsing of `deliveryDate` can also shift expiry checks by a day.
* **Fix:** Validate all inputs upfront (`qtyKg` must be a finite positive number, `distributorId`/`product` required, `deliveryDate` must be a valid non-past date normalized to UTC).

---

### 8. Empty Order Allowed When `allowPartial` Is `true`
* **Severity:** Medium
* **What is wrong:** If `allowPartial` is `true` and zero matching batches exist, `if (needed > 0 && !allowPartial)` is skipped and execution falls through to `Order.create()`.
* **What will actually happen in production:** The system creates an empty `RESERVED` order with `lines: []` and `total: 0`.
* **Fix:** Guard with `if (lines.length === 0) throw new Error('No stock available');` before creating the order.

---

### 9. Wrong Sort Order for Perishable Stock (FIFO Instead of FEFO)
* **Severity:** Low / Medium (Business Logic)
* **What is wrong:** Batches are sorted by `.sort({ harvestedAt: 1 })` (FIFO).
* **What will actually happen in production:** A newer harvest with a shorter shelf life may expire before an older harvest, increasing spoilage and waste in the warehouse.
* **Fix:** Sort by `.sort({ expiresAt: 1, harvestedAt: 1 })` (FEFO – First Expired, First Out) so soonest-expiring batches are allocated first.



Part B

# Perishable Stock & Order Allocation API

Node.js + Express + MongoDB API for perishable stock batching, FEFO allocation, pricing with discount caps, idempotent ordering, 15-minute reservations, and immutable stock ledger reconciliation.

## Prerequisites
- Node.js v18+
- MongoDB Replica Set (required for transactions)

## Setup
1. Install dependencies:
   ```bash
   npm install