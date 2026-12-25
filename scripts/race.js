// scripts/race.js
// Usage: node scripts/race.js
const crypto = require('crypto');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function runRaceTest() {
  const now = new Date();
  const harvestedAt = now.toISOString();
  // Delivery date aaj ki IST date mein rakhein (oyster 72h fresh rehta hai)
  const deliveryDate = new Date(now.getTime() + 5.5 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  // 1. 10 kg (10000 grams) stock create karein
  const batchRes = await fetch(`${BASE_URL}/batches`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      product: 'oyster',
      grade: 'A',
      grams: 10000,
      harvestedAt,
    }),
  });

  if (!batchRes.ok) {
    throw new Error(`Batch create failed: ${await batchRes.text()}`);
  }
  const batch = await batchRes.json();
  console.log(`Created batch ${batch.batchId} with ${batch.grams}g`);

  // 2. 50 parallel orders (1 kg = 1000g each) fire karein
  const totalOrders = 50;
  const orderPromises = Array.from({ length: totalOrders }, (_, i) =>
    fetch(`${BASE_URL}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Distributor-Id': `DIST-RACE-${i}`,
        'Idempotency-Key': `race-${crypto.randomUUID()}`,
      },
      body: JSON.stringify({
        product: 'oyster',
        grade: 'A',
        grams: 1000,
        deliveryDate,
        allowPartial: false,
      }),
    }).then(async (res) => ({
      status: res.status,
      body: await res.json(),
    }))
  );

  const results = await Promise.all(orderPromises);

  let succeeded = 0;
  let failed409 = 0;
  let otherErrors = 0;
  let totalAllocatedGrams = 0;

  for (const r of results) {
    if (r.status === 201) {
      succeeded++;
      const allocated = r.body.lines.reduce((sum, l) => sum + l.grams, 0);
      totalAllocatedGrams += allocated;
    } else if (r.status === 409) {
      failed409++;
    } else {
      otherErrors++;
    }
  }

  console.log(`Succeeded (201): ${succeeded}`);
  console.log(`Insufficient stock (409): ${failed409}`);
  console.log(`Other errors: ${otherErrors}`);
  console.log(`Total allocated: ${totalAllocatedGrams}g (${totalAllocatedGrams / 1000} kg)`);

  if (totalAllocatedGrams > 10000) {
    console.error('FAIL: Oversold! Allocated more than 10 kg.');
    process.exit(1);
  }
  console.log('PASS: No overselling detected.');
}

runRaceTest().catch((err) => {
  console.error(err);
  process.exit(1);
});