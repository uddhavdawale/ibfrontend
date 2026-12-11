const normalizeUnit = (value, fallback = 'unit') => {
  const unit = String(value ?? '').trim();
  return unit || fallback;
};

const formatNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('en-IN') : '—';
};

const pluralizeUnit = (unit, quantity) => {
  if (Number(quantity) === 1 || unit.endsWith('s')) return unit;
  if (/[sxz]$|ch$|sh$/i.test(unit)) return `${unit}es`;
  if (/[^aeiou]y$/i.test(unit)) return `${unit.slice(0, -1)}ies`;
  return `${unit}s`;
};

const createReferenceSuffix = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

const formatReferenceDate = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('');

export const generatePurchaseOrderNumber = (date = new Date(), suffix = createReferenceSuffix()) => {
  const datePart = formatReferenceDate(date);
  return `PO-${datePart}-${suffix.toUpperCase()}`;
};

export const generateSupplierInvoiceReference = (date = new Date(), suffix = createReferenceSuffix()) => {
  const datePart = formatReferenceDate(date);
  return `SI-${datePart}-${suffix.toUpperCase()}`;
};

export const isMedicalPharmacyStoreProfile = (profile = {}) => {
  const rawStoreType = [
    profile.storeType,
    profile.store_type,
    profile.shopType,
    profile.shop_type,
    profile.businessType,
    profile.business_type,
  ]
    .find((value) => typeof value === 'string' && value.trim());
  if (!rawStoreType) return profile.pharmacyInventoryEnabled === true;
  const storeType = normalizeUnit(rawStoreType, '').toUpperCase().replace(/[\s-]+/g, '_');
  return ['MEDICAL', 'MEDICAL_STORE', 'MEDICAL_SHOP', 'PHARMACY', 'PHARMACY_STORE', 'PHARMA', 'PHARMA_STORE'].includes(storeType);
};

export const getInventoryUnit = (product = {}) => normalizeUnit(
  [product?.inventoryUnit, product?.inventory_unit, product?.product?.inventoryUnit, product?.unit, product?.product?.unit]
    .find((value) => typeof value === 'string' && value.trim()),
);

export const getPurchaseUnit = (product = {}) => normalizeUnit(
  [product.purchaseUnit, product.purchase_unit, product.product?.purchaseUnit, product.unit, product.product?.unit]
    .find((value) => typeof value === 'string' && value.trim()),
);

export const getProductUnitConfiguration = (product = {}) => {
  const inventoryUnit = getInventoryUnit(product);
  const purchaseUnit = getPurchaseUnit(product);
  const unitsPerPurchaseUnit = Number(
    product.unitsPerPurchaseUnit ?? product.units_per_purchase_unit ?? product.product?.unitsPerPurchaseUnit ?? 1,
  );
  return {
    inventoryUnit,
    purchaseUnit,
    unitsPerPurchaseUnit: Number.isSafeInteger(unitsPerPurchaseUnit) && unitsPerPurchaseUnit > 0
      ? unitsPerPurchaseUnit
      : 1,
  };
};

export const formatQuantityWithUnit = (quantity, unit = 'unit') => {
  if (quantity === undefined || quantity === null || (typeof quantity === 'string' && !quantity.trim())) return '—';
  const numericQuantity = Number(quantity);
  if (!Number.isFinite(numericQuantity)) return '—';
  const normalizedUnit = normalizeUnit(unit);
  return `${formatNumber(numericQuantity)} ${pluralizeUnit(normalizedUnit, numericQuantity)}`;
};

export const formatPackStock = (stock = {}) => {
  if ([stock.fullPurchaseUnitQuantity, stock.looseInventoryUnitQuantity]
    .some((value) => value === undefined || value === null || value === '')) return '';
  const fullPacks = Number(stock.fullPurchaseUnitQuantity);
  const looseUnits = Number(stock.looseInventoryUnitQuantity);
  if (!Number.isFinite(fullPacks) || !Number.isFinite(looseUnits)) return '';
  return `${formatQuantityWithUnit(fullPacks, getPurchaseUnit(stock))} + ${formatQuantityWithUnit(looseUnits, getInventoryUnit(stock))} loose`;
};

export const formatReceivedQuantities = (item = {}) => {
  const receivedQuantity = item.receivedQuantity ?? item.quantity;
  const receivedUnit = item.receivedQuantityUnit ?? item.orderedUnit ?? item.quantityUnit ?? 'unit';
  const inventoryQuantity = item.inventoryQuantity;
  const inventoryUnit = item.inventoryUnit;
  if (receivedQuantity === undefined || inventoryQuantity === undefined
    || inventoryQuantity === null || !inventoryUnit) return '';
  return `Received: ${formatQuantityWithUnit(receivedQuantity, receivedUnit)} (${formatQuantityWithUnit(inventoryQuantity, inventoryUnit)})`;
};

export const buildPurchaseOrderLinePayload = (line, product = {}) => ({
  productId: Number(line.productId),
  quantity: Number(line.quantity),
  quantityUnit: getPurchaseUnit(product),
  unitCost: Number(line.unitCost),
  taxRate: line.taxRate === '' ? 0 : Number(line.taxRate),
});

export const getApiErrorMessage = (status, serverMessage, fallback = 'The request failed.') => {
  const message = String(serverMessage ?? '').trim();
  if (status === 401) return `Your session has expired. Sign in again.${message ? ` ${message}` : ''}`;
  if (status === 403) return `Access denied.${message ? ` ${message}` : ' You do not have permission to perform this action.'}`;
  if (status === 409) return `Conflict: ${message || 'The server record changed. Refresh and retry.'}`;
  if (status === 400) return `Validation error: ${message || fallback}`;
  return message || fallback;
};
