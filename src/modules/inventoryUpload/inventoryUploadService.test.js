import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseInventorySheet,
  parseInventoryXmlText,
  serializeInventoryRecordsToCsv,
} from './inventoryUploadParser.js';

const createFile = (name, contents) => new File([contents], name);

test('parses upload rows with stock and purchase unit configuration', async () => {
  const file = createFile(
    'inventory.csv',
    [
      'Item,SKU,HSN/SAC,MRP/ Item,QTY,Inventory Unit,Purchase Unit,Units Per Purchase Unit,Price/QTY,Min Stock',
      'Dining Chair,CHAIR-001,9401,4500,8,piece,carton,2,3200,2',
    ].join('\n'),
  );

  const [record] = await parseInventorySheet(file);

  assert.equal(record.product, 'Dining Chair');
  assert.equal(record.inventoryUnit, 'piece');
  assert.equal(record.purchaseUnit, 'carton');
  assert.equal(record.unitsPerPurchaseUnit, 2);
  assert.equal(record.qty, 8);
  assert.equal(record.price, 3200);
});

test('defaults omitted units and MRP without changing stock quantities', async () => {
  const file = createFile(
    'inventory.csv',
    [
      'Item,HSN/SAC,MRP/ Item,QTY,Price,Min Stock',
      'Storage Basket,4602,,5,499,1',
    ].join('\n'),
  );

  const [record] = await parseInventorySheet(file);

  assert.equal(record.sku, '4602');
  assert.equal(record.mrp, 499);
  assert.equal(record.inventoryUnit, 'unit');
  assert.equal(record.purchaseUnit, 'unit');
  assert.equal(record.unitsPerPurchaseUnit, 1);
  assert.equal(record.qty, 5);
});

test('accepts the documented backend upload headers without requiring HSN or MRP', async () => {
  const file = createFile(
    'backend-template.csv',
    [
      'Product,SKU,Qty,Min Stock,Price,Category',
      'Desk Lamp,LAMP-1,12,3,1299,Lighting',
    ].join('\n'),
  );

  const [record] = await parseInventorySheet(file);

  assert.equal(record.product, 'Desk Lamp');
  assert.equal(record.sku, 'LAMP-1');
  assert.equal(record.qty, 12);
  assert.equal(record.price, 1299);
  assert.equal(record.category, 'Lighting');
});

test('rejects duplicate SKUs and invalid pack conversions', async () => {
  const duplicateFile = createFile(
    'duplicate.csv',
    [
      'Item,SKU,HSN/SAC,MRP/ Item,QTY,Min Stock',
      'Chair A,CHAIR-1,9401,100,2,0',
      'Chair B,chair-1,9401,100,2,0',
    ].join('\n'),
  );
  await assert.rejects(parseInventorySheet(duplicateFile), /Duplicate SKU "chair-1"/);

  const invalidUnitFile = createFile(
    'invalid-unit.csv',
    [
      'Item,SKU,HSN/SAC,MRP/ Item,QTY,Min Stock,Units Per Purchase Unit',
      'Chair A,CHAIR-1,9401,100,2,0,1.5',
    ].join('\n'),
  );
  await assert.rejects(parseInventorySheet(invalidUnitFile), /positive whole number/);
});

test('serializes normalized records into the documented backend CSV contract', () => {
  const csv = serializeInventoryRecordsToCsv([{
    product: 'Dining, Chair',
    sku: 'CHAIR-001',
    hsnSac: '9401',
    mrp: 4500,
    price: 3200,
    qty: 8,
    inventoryUnit: 'piece',
    purchaseUnit: 'carton',
    unitsPerPurchaseUnit: 2,
    set: 'Carton of 2',
    pricePerQty: 3200,
    poNumber: 'PO-1',
    minStock: 2,
    category: 'Furniture',
  }]);

  assert.match(csv, /^Product,SKU,Qty,Min Stock,Price,Category,HSN\/SAC,/);
  assert.match(csv, /"Dining, Chair",CHAIR-001,8,2,3200,Furniture,9401,4500,piece,carton,2/);
});

test('maps XML leaf fields and blocks DTD/entity declarations', () => {
  const row = {
    localName: 'item',
    children: [
      { localName: 'product', children: [], textContent: 'Chair' },
      { localName: 'inventoryUnit', children: [], textContent: 'piece' },
    ],
  };
  class TestParser {
    parseFromString() {
      const documentElement = { localName: 'inventory', children: [row] };
      return {
        documentElement,
        querySelector: () => null,
        getElementsByTagName: () => [],
      };
    }
  }

  assert.deepEqual(parseInventoryXmlText('<inventory />', TestParser), [
    { product: 'Chair', inventoryunit: 'piece' },
  ]);
  assert.throws(
    () => parseInventoryXmlText('<!DOCTYPE inventory><inventory/>', TestParser),
    /must not contain document type or entity declarations/,
  );
});
