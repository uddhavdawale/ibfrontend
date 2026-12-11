import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfferMessage,
  applyOfferToCart,
  calculateOfferPrice,
  generatePromoCode,
  getEligibleOfferProducts,
  getOfferOptInStorageKey,
  readOffersEnabled,
  writeOffersEnabled,
} from './offerGeneratorUtils.js';

test('calculates percentage and fixed-amount offer prices to currency precision', () => {
  assert.deepEqual(calculateOfferPrice({
    price: 99.99,
    discountType: 'percent',
    discountValue: 15,
  }), {
    valid: true,
    originalPrice: 99.99,
    discountAmount: 15,
    offerPrice: 84.99,
  });
  assert.equal(calculateOfferPrice({
    price: 100,
    discountType: 'amount',
    discountValue: 25,
  }).offerPrice, 75);
});

test('generates a readable promo code using secure random bytes', () => {
  const promoCode = generatePromoCode({
    getRandomValues: (bytes) => {
      bytes.fill(0);
      return bytes;
    },
  });
  assert.equal(promoCode, 'IBSAVE-AAAAAAAA');
  assert.match(promoCode, /^IBSAVE-[A-HJ-NP-Z2-9]{8}$/);
  assert.throws(() => generatePromoCode(null), /Secure promo code generation is unavailable/);
});

test('rejects invalid discounts instead of creating a negative offer price', () => {
  assert.equal(calculateOfferPrice({
    price: 100,
    discountType: 'percent',
    discountValue: 101,
  }).valid, false);
  assert.equal(calculateOfferPrice({
    price: 100,
    discountType: 'amount',
    discountValue: 101,
  }).valid, false);
  assert.equal(calculateOfferPrice({
    price: 100,
    discountType: 'percent',
    discountValue: 100,
  }).valid, false);
  assert.equal(calculateOfferPrice({
    price: 100,
    discountType: 'amount',
    discountValue: 0.001,
  }).valid, false);
  assert.equal(calculateOfferPrice({
    price: 0,
    discountType: 'amount',
    discountValue: 1,
  }).valid, false);
});

test('normalizes searched inventory products and excludes items without price or stock', () => {
  const eligible = getEligibleOfferProducts([
    { id: 1, name: 'Search result', price: '12.50', quantity: '4', sku: 'SKU-1' },
    { productId: 2, productName: 'No stock', sellingPrice: 20, quantity: 0 },
    { id: 3, name: 'No price', quantity: 2 },
    { id: 4, name: 'Missing quantity', price: 10 },
  ]);

  assert.equal(eligible.length, 1);
  assert.equal(eligible[0].id, 1);
  assert.equal(eligible[0].qty, 4);
  assert.equal(eligible[0].price, 12.5);
  assert.equal(eligible[0].sku, 'SKU-1');
});

test('applies an active offer to the matching bill line and keeps its quantity', () => {
  const product = { id: 8, name: 'Tea', price: 100, stock: 5 };
  const result = applyOfferToCart(
    [{ ...product, qty: 2 }],
    product,
    {
      id: 44,
      productId: 8,
      promoCode: 'IBSAVE-ABCDEFG2',
      originalPrice: 100,
      offerPrice: 85,
      startsOn: '2026-12-10',
      endsOn: '2026-12-17',
    },
    { today: '2026-12-12' },
  );

  assert.equal(result.success, true);
  assert.equal(result.cart.length, 1);
  assert.equal(result.cart[0].qty, 2);
  assert.equal(result.cart[0].price, 85);
  assert.equal(result.cart[0].appliedOffer.discountAmount, 15);
  assert.equal(result.cart[0].appliedOffer.promoCode, 'IBSAVE-ABCDEFG2');
  assert.equal(result.cart[0].appliedOffer.promotionId, 44);
});

test('adds the eligible product when a promo code is applied before the item is in the bill', () => {
  const product = { id: 8, name: 'Tea', price: 100, stock: 5 };
  const result = applyOfferToCart(
    [],
    product,
    {
      productId: 8,
      code: 'IBSAVE-ABCDEFG2',
      originalPrice: 100,
      offerPrice: 85,
      startsOn: '2026-12-10',
      endsOn: '2026-12-17',
    },
    { today: '2026-12-12' },
  );

  assert.equal(result.success, true);
  assert.equal(result.cart.length, 1);
  assert.equal(result.cart[0].qty, 1);
  assert.equal(result.cart[0].price, 85);
  assert.equal(result.cart[0].appliedOffer.promoCode, 'IBSAVE-ABCDEFG2');
});

test('rejects expired, stale-price, and out-of-stock bill offers', () => {
  const product = { id: 8, name: 'Tea', price: 105, stock: 0 };
  const offer = {
    productId: 8,
    originalPrice: 100,
    offerPrice: 85,
    startsOn: '2026-12-10',
    endsOn: '2026-12-17',
  };
  assert.equal(applyOfferToCart([], product, offer, { today: '2026-12-12' }).success, false);
  assert.equal(
    applyOfferToCart([], { ...product, price: 100 }, offer, { today: '2026-12-20' }).success,
    false,
  );
  assert.equal(
    applyOfferToCart([], { ...product, price: 100 }, offer, { today: '2026-12-12' }).success,
    false,
  );
});

test('scopes opt-in to a store and persists enabled state', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  writeOffersEnabled(storage, 'Store A', true);
  assert.equal(readOffersEnabled(storage, 'Store A'), true);
  assert.equal(readOffersEnabled(storage, 'Store B'), false);
  assert.equal(getOfferOptInStorageKey('Store A'), getOfferOptInStorageKey('store a'));
  assert.throws(() => getOfferOptInStorageKey(''));
});

test('builds a concise shareable offer message with validity dates', () => {
  const message = buildOfferMessage({
    storeName: 'Corner Shop',
    productName: 'Tea',
    offerPrice: 85,
    discountAmount: 15,
    startsOn: '2026-12-10',
    endsOn: '2026-12-17',
    promoCode: 'IBSAVE-TEA12345',
  });
  assert.match(message, /Corner Shop/);
  assert.match(message, /Tea: now ₹85\.00/);
  assert.match(message, /Valid 10 Dec 2026 to 17 Dec 2026/);
  assert.match(message, /Use promo code IBSAVE-TEA12345 at checkout/);
});
