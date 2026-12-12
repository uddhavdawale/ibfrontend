import { formatQuantityWithUnit, getProductUnitConfiguration } from '../../utils/pharmacyUnits.js';

export const getRetailPage = (payload = {}) => {
  const candidates = [
    payload.content,
    payload.data?.content,
    payload.entries,
    payload.entries?.content,
    payload.data?.entries?.content,
  ];
  const content = candidates.find(Array.isArray) || [];
  const page = payload.page && typeof payload.page === 'object'
    ? payload.page
    : payload.data?.page && typeof payload.data.page === 'object'
      ? payload.data.page
      : payload;
  const totalElements = Number(page.totalElements ?? page.totalItems ?? content.length);
  const totalPages = Number(page.totalPages ?? (totalElements ? 1 : 0));
  const number = Number(page.number ?? (typeof page.page === 'number' ? page.page : 0));
  return {
    content,
    number: Number.isFinite(number) && number >= 0 ? number : 0,
    totalElements: Number.isFinite(totalElements) && totalElements >= 0 ? totalElements : content.length,
    totalPages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 0,
  };
};

export const getRetailUnitFactor = (product, quantityUnit) => {
  const units = getProductUnitConfiguration(product);
  return quantityUnit === units.purchaseUnit ? units.unitsPerPurchaseUnit : 1;
};

export const formatRetailOrderEquivalent = (quantity, product, quantityUnit) => {
  const units = getProductUnitConfiguration(product);
  const factor = getRetailUnitFactor(product, quantityUnit);
  return formatQuantityWithUnit(Number(quantity) * factor, units.inventoryUnit);
};

export const buildRetailPurchaseOrderLine = (line) => {
  const payload = {
    productId: Number(line.productId),
    quantity: Number(line.quantity),
    unitCost: Number(line.unitCost),
  };
  if (line.quantityUnit) payload.quantityUnit = line.quantityUnit;
  if (line.taxRate !== '' && line.taxRate !== undefined && line.taxRate !== null) {
    payload.taxRate = Number(line.taxRate);
  }
  return payload;
};

export const isRetailPurchaseOrderNumber = (value) => (
  typeof value === 'string' && /^PO\d{6}-\d{2}$/.test(value)
);

export const isRetailSupplierInvoiceNumber = (value) => (
  typeof value === 'string' && /^CUPINC\d{6}--\d{2,}$/.test(value)
);

export const estimateRetailReturnCredit = (item, inventoryQuantity) => {
  const quantity = Number(inventoryQuantity);
  const factor = Number(item.unitsPerOrderUnit) || 1;
  const unitCost = Number(item.unitCost) || 0;
  const taxRate = Number(item.taxRate) || 0;
  const grossCost = (unitCost * quantity) / factor;
  return Math.round(grossCost * (1 + taxRate / 100) * 100) / 100;
};

export const canCancelRetailPurchaseOrder = (order) => (
  order?.status === 'ORDERED'
  && (order.items || []).every((item) => Number(item.receivedQuantity) === 0)
  && !order.supplierInvoiceNumber
  && (order.payments || []).length === 0
);

export const getRetailCategoryCopy = (category) => ({
  GENERAL: 'Standard retail purchasing. Stock is tracked in each product’s inventory unit.',
  CLOTHING: 'Track each size or colour variant as a separate product/SKU; variant matrices are not supported yet.',
  ELECTRONICS: 'Per-device serial/IMEI and warranty tracking are not supported yet.',
  FURNITURE: 'Dimensions and furniture-specific attributes are not supported yet.',
}[category] || 'Shared retail supplier procurement for your store.');
