const SHELF_LIFE_HOURS = {
  oyster: 72,
  button: 120,
  dried: 180 * 24, // 180 days
};

function computeExpiresAt(product, harvestedAt) {
  const hours = SHELF_LIFE_HOURS[product];
  if (!hours) {
    throw new Error(`Unknown product: ${product}`);
  }
  const harvestDate = new Date(harvestedAt);
  if (Number.isNaN(harvestDate.getTime())) {
    throw new Error('Invalid harvestedAt timestamp');
  }
  return new Date(harvestDate.getTime() + hours * 60 * 60 * 1000);
}

// "YYYY-MM-DD" ko IST ke end-of-day (23:59:59+05:30) mein convert karta hai
function getEndOfDeliveryDayIST(deliveryDateStr) {
  if (typeof deliveryDateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDateStr)) {
    throw new Error('deliveryDate must be in YYYY-MM-DD format');
  }
  const endOfDay = new Date(`${deliveryDateStr}T23:59:59.999+05:30`);
  if (Number.isNaN(endOfDay.getTime())) {
    throw new Error('Invalid deliveryDate');
  }
  return endOfDay;
}

module.exports = {
  SHELF_LIFE_HOURS,
  computeExpiresAt,
  getEndOfDeliveryDayIST,
};