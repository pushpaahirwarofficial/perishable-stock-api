// Base prices per kg in paise (document mein fixed rate nahi diya hai, isliye README mein yeh assumption mention karein)
const BASE_PRICE_PER_KG_PAISE = {
  oyster: 20000, // ₹200 / kg
  button: 15000, // ₹150 / kg
  dried: 80000,  // ₹800 / kg
};

const TIER_DISCOUNT_RATE = {
  Silver: 0,
  Gold: 0.05,
  Platinum: 0.08,
};

function getDistributorTier(distributorId) {
  // Simple assumption: prefix se tier detect karein (e.g., "PLAT-1" -> Platinum, "GOLD-1" -> Gold)
  const id = String(distributorId || '').toUpperCase();
  if (id.startsWith('PLAT')) return 'Platinum';
  if (id.startsWith('GOLD')) return 'Gold';
  return 'Silver';
}

function calculateLineAmountPaise({ product, grade, grams, expiresAt, distributorId, now = new Date() }) {
  const basePerKg = BASE_PRICE_PER_KG_PAISE[product];
  if (!basePerKg) {
    throw new Error(`No base price configured for product: ${product}`);
  }

  // Integer base price (paise)
  const basePaise = Math.round((grams * basePerKg) / 1000);
  let pricePaise = basePaise;

  // 1. Grade B -> 15% cheaper
  if (grade === 'B') {
    pricePaise = pricePaise * 0.85;
  }

  // 2. Distributor tier discount (Silver 0%, Gold 5%, Platinum 8%)
  const tier = getDistributorTier(distributorId);
  const tierRate = TIER_DISCOUNT_RATE[tier] || 0;
  if (tierRate > 0) {
    pricePaise = pricePaise * (1 - tierRate);
  }

  // 3. Less than 24 hours left at order time -> 20% extra off
  const hoursLeft = (new Date(expiresAt).getTime() - now.getTime()) / (60 * 60 * 1000);
  if (hoursLeft < 24) {
    pricePaise = pricePaise * 0.8;
  }

  // 4. Cap: total discount can never be more than 25% of base price
  const minAllowedPaise = Math.ceil(basePaise * 0.75);
  const finalPaise = Math.max(Math.round(pricePaise), minAllowedPaise);

  return finalPaise;
}

module.exports = {
  BASE_PRICE_PER_KG_PAISE,
  TIER_DISCOUNT_RATE,
  getDistributorTier,
  calculateLineAmountPaise,
};