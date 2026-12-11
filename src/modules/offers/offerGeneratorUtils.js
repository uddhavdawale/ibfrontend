export const normalizeOfferProduct = (product) => {
  if (!product || typeof product !== 'object') return null;
  const quantity = Number(
    product.qty ?? product.stock ?? product.quantity ?? product.ItemQty ?? 0,
  );
  return {
    ...product,
    id: product.id ?? product.productId,
    name: String(product.name || product.itemName || product.productName || '').trim(),
    sku: String(product.sku || product.code || '').trim(),
    price: Number(product.price ?? product.sellingPrice ?? product.salePrice ?? product.unitPrice ?? 0),
    qty: Number.isFinite(quantity) ? quantity : 0,
  };
};

export const getEligibleOfferProducts = (products) => (
  (Array.isArray(products) ? products : [])
    .map(normalizeOfferProduct)
    .filter((product) => (
      product
      && product.id !== undefined
      && product.id !== null
      && product.name
      && Number.isFinite(product.price)
      && product.price > 0
      && product.qty > 0
    ))
    .sort((left, right) => left.name.localeCompare(right.name))
);

export const getOfferOptInStorageKey = (scopeId) => {
  const normalizedScope = String(scopeId || '').trim().toLowerCase();
  if (!normalizedScope) throw new Error('A store identifier is required to save offer preferences.');
  return `ib-offers:enabled:v1:${encodeURIComponent(normalizedScope)}`;
};

export const readOffersEnabled = (storage, scopeId) => (
  storage.getItem(getOfferOptInStorageKey(scopeId)) === 'true'
);

export const writeOffersEnabled = (storage, scopeId, enabled) => {
  storage.setItem(getOfferOptInStorageKey(scopeId), String(Boolean(enabled)));
};

const PROMO_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const generatePromoCode = (cryptoProvider = globalThis.crypto) => {
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
    throw new Error('Secure promo code generation is unavailable in this browser.');
  }
  const randomBytes = cryptoProvider.getRandomValues(new Uint8Array(8));
  const suffix = Array.from(randomBytes, (byte) => PROMO_CODE_ALPHABET[byte & 31]).join('');
  return `IBSAVE-${suffix}`;
};

export const calculateOfferPrice = ({ price, discountType, discountValue }) => {
  const originalPrice = Number(price);
  const value = Number(discountValue);
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    return { valid: false, error: 'Choose a product with a valid selling price.' };
  }
  if (!Number.isFinite(value) || value <= 0) {
    return { valid: false, error: 'Enter a discount greater than zero.' };
  }

  let discountAmount;
  if (discountType === 'percent') {
    if (value >= 100) return { valid: false, error: 'The discount must leave at least ₹0.01 payable.' };
    discountAmount = originalPrice * value / 100;
  } else if (discountType === 'amount') {
    if (value >= originalPrice) {
      return { valid: false, error: 'The discount must leave at least ₹0.01 payable.' };
    }
    discountAmount = value;
  } else {
    return { valid: false, error: 'Choose a valid discount type.' };
  }

  const roundedOriginalPrice = Math.round((originalPrice + Number.EPSILON) * 100) / 100;
  const roundedDiscount = Math.round((discountAmount + Number.EPSILON) * 100) / 100;
  const offerPrice = Math.round((roundedOriginalPrice - roundedDiscount + Number.EPSILON) * 100) / 100;
  if (roundedDiscount < 0.01 || offerPrice < 0.01 || offerPrice >= roundedOriginalPrice) {
    return { valid: false, error: 'The discount must leave at least ₹0.01 payable.' };
  }
  return {
    valid: true,
    originalPrice: roundedOriginalPrice,
    discountAmount: roundedDiscount,
    offerPrice,
  };
};

export const applyOfferToCart = (cart, product, offer, { allowOutOfStock = false, today } = {}) => {
  const currency = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  if (!product || String(product.id) !== String(offer?.productId)) {
    return { success: false, error: 'The offered product is no longer available. Recreate the offer and try again.' };
  }

  const currentPrice = Number(product.price);
  const originalPrice = Number(offer.originalPrice);
  const offerPrice = Number(offer.offerPrice);
  if (
    !Number.isFinite(currentPrice)
    || !Number.isFinite(originalPrice)
    || !Number.isFinite(offerPrice)
    || currentPrice <= 0
    || offerPrice < 0.01
    || currency(currentPrice) !== currency(originalPrice)
    || offerPrice >= originalPrice
  ) {
    return { success: false, error: 'The product price changed or the offer is invalid. Recreate the offer before applying it.' };
  }

  const localToday = today || (() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 10);
  })();
  if (!offer.startsOn || !offer.endsOn || localToday < offer.startsOn || localToday > offer.endsOn) {
    return { success: false, error: 'This offer is not currently valid and cannot be applied to a bill.' };
  }

  const currentCart = Array.isArray(cart) ? cart : [];
  const existingItem = currentCart.find((item) => String(item.id) === String(product.id));
  const quantity = Number(existingItem ? existingItem.qty : 1);
  const stock = Number(product.stock ?? product.quantity ?? 0);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { success: false, error: 'The bill has an invalid quantity for this product.' };
  }
  if (!allowOutOfStock && (!Number.isFinite(stock) || stock < quantity)) {
    return { success: false, error: `${product.name} does not have enough stock for this bill.` };
  }

  const appliedOffer = {
    promoCode: offer.promoCode || offer.code || '',
    promotionId: offer.id || offer.promotionId || null,
    originalPrice: currency(originalPrice),
    discountAmount: currency(originalPrice - offerPrice),
    startsOn: offer.startsOn,
    endsOn: offer.endsOn,
  };
  const nextItem = {
    ...product,
    ...existingItem,
    price: currency(offerPrice),
    qty: quantity,
    appliedOffer,
  };
  const nextCart = existingItem
    ? currentCart.map((item) => String(item.id) === String(product.id) ? nextItem : item)
    : [...currentCart, nextItem];

  return {
    success: true,
    cart: nextCart,
    message: `${product.name} added to the bill at ₹${currency(offerPrice).toFixed(2)} per unit.`,
  };
};

export const buildOfferMessage = ({
  storeName,
  productName,
  offerPrice,
  discountAmount,
  startsOn,
  endsOn,
  promoCode,
}) => {
  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime())
      ? ''
      : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  };
  const validity = startsOn && endsOn
    ? `Valid ${formatDate(startsOn)} to ${formatDate(endsOn)}.`
    : '';
  return [
    `Special offer${storeName ? ` from ${storeName}` : ''}!`,
    `${productName}: now ₹${Number(offerPrice).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    `You save ₹${Number(discountAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    promoCode && `Use promo code ${promoCode} at checkout.`,
    validity,
    'Visit us today!',
  ].filter(Boolean).join('\n');
};
