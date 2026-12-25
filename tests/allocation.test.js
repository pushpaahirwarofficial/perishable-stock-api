const { computeExpiresAt, getEndOfDeliveryDayIST } = require('../src/services/dateUtils');
const { calculateLineAmountPaise } = require('../src/services/pricingService');

describe('Date & IST Delivery-Date Rules', () => {
  test('oyster shelf life is 72 hours', () => {
    const harvested = '2026-11-21T06:00:00+05:30';
    const expires = computeExpiresAt('oyster', harvested);
    const diffHours = (expires.getTime() - new Date(harvested).getTime()) / (60 * 60 * 1000);
    expect(diffHours).toBe(72);
  });

  test('button shelf life is 120 hours and dried is 180 days', () => {
    const harvested = '2026-11-21T06:00:00+05:30';
    const buttonExp = computeExpiresAt('button', harvested);
    const driedExp = computeExpiresAt('dried', harvested);
    expect((buttonExp - new Date(harvested)) / (60 * 60 * 1000)).toBe(120);
    expect((driedExp - new Date(harvested)) / (24 * 60 * 60 * 1000)).toBe(180);
  });

  test('IST end-of-day is 23:59:59.999+05:30', () => {
    const endOfDay = getEndOfDeliveryDayIST('2026-11-22');
    expect(endOfDay.toISOString()).toBe('2026-11-22T18:29:59.999Z');
  });
});

describe('Pricing & Discount Cap Rules', () => {
  test('Silver Grade A with >24h expiry pays full base price', () => {
    const now = new Date('2026-11-21T00:00:00Z');
    const expiresAt = new Date('2026-11-25T00:00:00Z');
    const amount = calculateLineAmountPaise({
      product: 'oyster', // 20000 paise/kg
      grade: 'A',
      grams: 1000,
      expiresAt,
      distributorId: 'SILV-1',
      now,
    });
    expect(amount).toBe(20000);
  });

  test('Grade B gets 15% discount', () => {
    const now = new Date('2026-11-21T00:00:00Z');
    const expiresAt = new Date('2026-11-25T00:00:00Z');
    const amount = calculateLineAmountPaise({
      product: 'oyster',
      grade: 'B',
      grams: 1000,
      expiresAt,
      distributorId: 'SILV-1',
      now,
    });
    expect(amount).toBe(17000); // 15% off on 20000
  });

  test('Stacked discounts (Grade B + Platinum + <24h expiry) are capped at 25% max', () => {
    const now = new Date('2026-11-21T00:00:00Z');
    const expiresAt = new Date('2026-11-21T10:00:00Z'); // < 24h left
    const amount = calculateLineAmountPaise({
      product: 'oyster',
      grade: 'B',
      grams: 1000,
      expiresAt,
      distributorId: 'PLAT-99',
      now,
    });
    // Base 20000 ka max 25% discount = minimum 15000 paise
    expect(amount).toBe(15000);
  });
});