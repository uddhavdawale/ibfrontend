import * as XLSX from 'xlsx';

export const REQUIRED_INVENTORY_COLUMNS = [
  'Product',
  'SKU (or HSN/SAC)',
  'Qty',
  'Min Stock',
  'Price (or Price/QTY)',
];

export const INVENTORY_TEMPLATE_COLUMNS = [
  'Item',
  'SKU',
  'HSN/SAC',
  'MRP/ Item',
  'QTY',
  'Inventory Unit',
  'Purchase Unit',
  'Units Per Purchase Unit',
  'Set',
  'Price/QTY',
  'PO Number',
  'Min Stock',
  'Category',
];

export const MAX_PREVIEW_ROWS = 25;

export const getInventoryPreviewRows = (records = [], limit = MAX_PREVIEW_ROWS) =>
  records.slice(0, Math.max(0, Number.isFinite(limit) ? limit : MAX_PREVIEW_ROWS));

const REQUIRED_COLUMN_ALIASES = {
  item: ['Item', 'Product', 'Name'],
  sku: ['SKU', 'Product SKU', 'HSN/SAC', 'HSN', 'HSN SAC', 'HSNSAC'],
  qty: ['QTY', 'Qty', 'Quantity'],
  minStock: ['Min Stock', 'MinStock'],
  price: ['Price', 'Unit Price', 'Price/QTY', 'Price per Qty', 'MRP/ Item', 'MRP/Item', 'MRP'],
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_UPLOAD_ROWS = 5000;

const normalizeHeader = (value = '') =>
  String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const readValue = (row = {}, ...keys) => {
  const normalizedKeys = new Set(keys.map((key) => normalizeHeader(key)));

  for (const key of keys) {
    const value = row[key] ?? row[normalizeHeader(key)];
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return value;
    }
  }

  for (const key of Object.keys(row)) {
    if (normalizedKeys.has(normalizeHeader(key))) {
      const value = row[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        return value;
      }
    }
  }

  return undefined;
};

const canonicalizeRow = (row = {}) => {
  const itemName = readValue(row, 'Item', 'item', 'Product', 'product', 'Name', 'name');
  const sku = readValue(row, 'SKU', 'sku', 'Product SKU', 'product sku');
  const hsnSac = readValue(
    row,
    'HSN/SAC',
    'HSN',
    'HSN SAC',
    'hsn sac',
    'hsnSac',
    'HSNSAC',
    'hsn'
  );
  const qty = readValue(row, 'QTY', 'qty', 'Qty', 'Quantity', 'quantity');
  const setValue = readValue(row, 'Set', 'set', 'Set Qty', 'set qty', 'setQty') ?? 1;
  const mrp = readValue(
    row,
    'MRP/ Item',
    'MRP/Item',
    'MRP Item',
    'mrp item',
    'MRP',
    'mrp',
  );
  const price = readValue(
    row,
    'Price',
    'price',
    'Unit Price',
    'unit price',
    'unitPrice',
    'Price/QTY',
    'price qty'
  );
  const pricePerQty = readValue(
    row,
    'Price/QTY',
    'price qty',
    'Price per Qty',
    'price per qty',
    'Price per Quantity',
    'price per quantity',
    'priceQty'
  ) ?? 0;
  const poNumber = readValue(row, 'PO Number', 'po number', 'PO', 'po', 'poNumber') ?? '';
  const minStock = readValue(row, 'Min Stock', 'min stock', 'MinStock', 'minStock', 'minstock');
  const category = readValue(row, 'Category', 'category', 'Categories', 'categories') ?? 'General';
  const inventoryUnit = readValue(row, 'Inventory Unit', 'inventoryUnit', 'Stock Unit') ?? 'unit';
  const purchaseUnit = readValue(row, 'Purchase Unit', 'purchaseUnit', 'Supplier Unit') ?? inventoryUnit;
  const unitsPerPurchaseUnit = readValue(
    row,
    'Units Per Purchase Unit',
    'unitsPerPurchaseUnit',
    'Units Per Set',
    'Pack Size',
  ) ?? 1;
  const normalizedPrice = Number(price || mrp || pricePerQty || 0);

  return {
    product: String(itemName || '').trim(),
    // Older retailer sheets may identify an item only by its HSN/SAC value.
    sku: String(sku || hsnSac || '').trim(),
    qty: Number(qty || 0),
    minStock: Number(minStock || 0),
    price: normalizedPrice,
    category: String(category || 'General').trim() || 'General',
    set: String(setValue ?? 1).trim() || '1',
    poNumber: String(poNumber || '').trim(),
    hsnSac: String(hsnSac || '').trim(),
    mrp: Number(mrp || normalizedPrice || 0),
    pricePerQty: Number(pricePerQty || normalizedPrice || 0),
    inventoryUnit: String(inventoryUnit || 'unit').trim() || 'unit',
    purchaseUnit: String(purchaseUnit || inventoryUnit || 'unit').trim() || 'unit',
    unitsPerPurchaseUnit: Number(unitsPerPurchaseUnit ?? 1),
  };
};

const isPositiveNumber = (value) => Number.isFinite(value) && value > 0;
const isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0;
const validateRecord = (record, rowNumber) => {
  const errors = [];

  if (!record.product) errors.push(`Row ${rowNumber}: Product is required`);
  if (record.product.length > 200) errors.push(`Row ${rowNumber}: Product must be <= 200 characters`);

  if (record.hsnSac.length > 100) errors.push(`Row ${rowNumber}: HSN/SAC must be <= 100 characters`);

  if (!record.sku) errors.push(`Row ${rowNumber}: SKU or HSN/SAC is required`);
  if (record.sku.length > 100) errors.push(`Row ${rowNumber}: SKU must be <= 100 characters`);

  if (!isNonNegativeInteger(record.qty)) errors.push(`Row ${rowNumber}: Qty must be a non-negative integer`);
  if (!isNonNegativeInteger(record.minStock)) errors.push(`Row ${rowNumber}: Min Stock must be a non-negative integer`);

  if (!isPositiveNumber(record.mrp)) errors.push(`Row ${rowNumber}: MRP/ Item must be a positive number`);
  if (!isPositiveNumber(record.price)) errors.push(`Row ${rowNumber}: Price must be a positive number`);
  if (!isPositiveNumber(record.pricePerQty)) errors.push(`Row ${rowNumber}: Price/QTY must be a positive number`);
  if (!record.inventoryUnit || record.inventoryUnit.length > 32) {
    errors.push(`Row ${rowNumber}: Inventory Unit is required and must be 32 characters or fewer`);
  }
  if (!record.purchaseUnit || record.purchaseUnit.length > 32) {
    errors.push(`Row ${rowNumber}: Purchase Unit is required and must be 32 characters or fewer`);
  }
  if (!Number.isSafeInteger(record.unitsPerPurchaseUnit) || record.unitsPerPurchaseUnit <= 0) {
    errors.push(`Row ${rowNumber}: Units Per Purchase Unit must be a positive whole number`);
  }
  return errors;
};

export const parseInventoryXmlText = (xmlText, Parser = globalThis.DOMParser) => {
  if (typeof Parser !== 'function') {
    throw new Error('XML import requires a browser with built-in XML parsing support.');
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('XML files must not contain document type or entity declarations.');
  }

  const document = new Parser().parseFromString(xmlText, 'application/xml');
  if (document.querySelector('parsererror') || document.getElementsByTagName('parsererror').length > 0) {
    throw new Error('The selected XML file is not well-formed.');
  }

  const root = document.documentElement;
  const rootName = String(root.localName || root.tagName || '').split(':').pop().toLowerCase();
  if (!['inventory', 'products'].includes(rootName)) {
    throw new Error('XML must use an <inventory> or <products> root element.');
  }

  const rowElements = Array.from(root.children).filter((element) => (
    ['item', 'product'].includes(String(element.localName || element.tagName || '').split(':').pop().toLowerCase())
  ));
  if (rowElements.length === 0) {
    throw new Error('No <item> or <product> rows were found in the XML file.');
  }
  if (rowElements.length > MAX_UPLOAD_ROWS) {
    throw new Error(`Maximum ${MAX_UPLOAD_ROWS} rows are allowed per upload.`);
  }

  return rowElements.map((rowElement, rowIndex) => {
    const row = {};
    for (const field of Array.from(rowElement.children)) {
      if (field.children.length > 0) {
        throw new Error(`XML row ${rowIndex + 1} contains a nested field that is not supported.`);
      }
      const fieldName = String(field.localName || field.tagName || '').split(':').pop();
      row[normalizeHeader(fieldName)] = field.textContent.trim();
    }
    return row;
  });
};

const normalizeInventoryRows = (rawRows) => {
  if (!rawRows.length) {
    throw new Error('No rows were found in the selected file.');
  }
  if (rawRows.length > MAX_UPLOAD_ROWS) {
    throw new Error(`Maximum ${MAX_UPLOAD_ROWS} rows are allowed per upload.`);
  }

  const firstRow = rawRows[0];
  const availableColumns = Object.keys(firstRow || {});
  const availableNormalized = new Set(availableColumns.map((column) => normalizeHeader(column)));
  const missingLogicalColumns = Object.entries(REQUIRED_COLUMN_ALIASES)
    .filter(([, aliases]) => !aliases.some((alias) => availableNormalized.has(normalizeHeader(alias))))
    .map(([column]) => column);

  if (missingLogicalColumns.length > 0) {
    const headerLabels = {
      item: 'Item',
      sku: 'SKU (or HSN/SAC)',
      qty: 'QTY',
      minStock: 'Min Stock',
      price: 'Price (or Price/QTY)',
    };

    throw new Error(`Missing required columns: ${missingLogicalColumns.map((column) => headerLabels[column] || column).join(', ')}.`);
  }

  const rowErrors = [];
  const seenSkus = new Map();
  const normalizedRecords = rawRows.map((row, index) => {
    const normalizedRow = {};
    Object.entries(row).forEach(([key, value]) => {
      normalizedRow[normalizeHeader(key)] = value;
    });
    const record = canonicalizeRow(normalizedRow);
    rowErrors.push(...validateRecord(record, index + 2));
    const skuKey = record.sku.toLowerCase();
    if (skuKey && seenSkus.has(skuKey)) {
      rowErrors.push(`Row ${index + 2}: Duplicate SKU "${record.sku}" (first used on row ${seenSkus.get(skuKey)}).`);
    } else if (skuKey) {
      seenSkus.set(skuKey, index + 2);
    }
    return record;
  });

  if (rowErrors.length > 0) {
    throw new Error(`Inventory upload validation failed:\n${rowErrors.slice(0, 25).join('\n')}`);
  }

  return normalizedRecords;
};

export const parseInventorySheet = async (file) => {
  if (!file) {
    throw new Error('Please choose a CSV, Excel, or XML file.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File size exceeds 5 MB limit.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase();
  if (!['csv', 'xls', 'xlsx', 'xml'].includes(extension || '')) {
    throw new Error('Only CSV, XLS, XLSX, and XML files are supported.');
  }

  let rawRows;
  if (extension === 'xml') {
    const xmlText = typeof file.text === 'function'
      ? await file.text()
      : new TextDecoder().decode(await file.arrayBuffer());
    rawRows = parseInventoryXmlText(xmlText);
  } else {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) {
      throw new Error('The selected sheet is empty.');
    }
    rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  }

  return normalizeInventoryRows(rawRows);
};

export const serializeInventoryRecordsToCsv = (records = []) => {
  const escapeCsv = (value) => {
    const text = value === undefined || value === null ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = [
    [
      'Product',
      'SKU',
      'Qty',
      'Min Stock',
      'Price',
      'Category',
      'HSN/SAC',
      'MRP/ Item',
      'Inventory Unit',
      'Purchase Unit',
      'Units Per Purchase Unit',
      'Set',
      'Price/QTY',
      'PO Number',
    ],
    ...records.map((record) => {
      return [
        record.product,
        record.sku,
        record.qty,
        record.minStock,
        record.price,
        record.category,
        record.hsnSac,
        record.mrp,
        record.inventoryUnit,
        record.purchaseUnit,
        record.unitsPerPurchaseUnit,
        record.set,
        record.pricePerQty,
        record.poNumber,
      ];
    }),
  ];
  return rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n');
};

