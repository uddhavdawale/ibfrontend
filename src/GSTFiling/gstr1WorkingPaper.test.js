import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { buildGstr1WorkingPaper, GSTR1_MANUAL_TEMPLATES } from './gstr1WorkingPaper.js';

test('builds a working paper with all manual GSTR-1 sections and review instructions', () => {
  const manualEntries = [
    {
      id: 31,
      section: 'b2b_flags',
      values: {
        Invoice_No: 'INV2611001ABC1234',
        Supplier_GSTIN: '27ABCDE1234F1Z5',
        Recipient_GSTIN: '29ABCDE1234F1Z5',
        Portal_Table: '4B',
        Reverse_Charge: 'Yes',
        Tax_Rate: '18',
      },
    },
    {
      id: 32,
      section: 'exports',
      values: {
        Invoice_No: 'EXP-001',
        Shipping_Bill_No: '1234567',
        GST_Payment_Option: 'With payment',
      },
    },
    {
      id: 33,
      section: 'b2cs_cess',
      values: { Place_of_Supply: '29', Tax_Rate: '5', Cess: '2' },
    },
    {
      id: 34,
      section: 'hsn_summary',
      values: {
        Supply_Category: 'B2B',
        HSN_SAC: '123456',
        GST_UQC: 'PCS',
        Quantity: '1',
        Tax_Rate: '18',
        Taxable_Value: '100',
      },
    },
    {
      id: 35,
      section: 'b2b_flags',
      values: {
        Invoice_No: 'INV2611001ABC1234',
        Supplier_GSTIN: '29ABCDE1234F1Z5',
        Recipient_GSTIN: '29ABCDE1234F1Z5',
        Portal_Table: '6C',
        Tax_Rate: '18',
        Cess: '5',
      },
    },
  ];
  const workbook = buildGstr1WorkingPaper({
    period: '2026-11',
    invoiceCount: 1,
    b2bInvoiceCount: 1,
    b2cInvoiceCount: 0,
    b2cLargeInvoiceCount: 0,
    b2cOthersInvoiceCount: 0,
    unclassifiedInvoiceCount: 0,
    supplierGstins: ['27ABCDE1234F1Z5'],
    totals: { taxableValue: 100, cgst: 9, sgst: 9, igst: 0, totalTax: 18, invoiceValue: 118 },
    b2bInvoices: [{
      invoiceNo: 'INV2611001ABC1234',
      date: '2026-11-03',
      supplierGstin: '27ABCDE1234F1Z5',
      buyerGstin: '29ABCDE1234F1Z5',
      buyerName: 'Buyer',
      placeOfSupply: '29',
      supplyType: 'INTER',
      taxableValue: 100,
      cgst: 0,
      sgst: 0,
      igst: 18,
      invoiceValue: 118,
      items: [{
        description: 'Item',
        hsn: '123456',
        quantity: 1,
        unit: 'piece',
        rate: 18,
        taxableValue: 100,
        cgst: 0,
        sgst: 0,
        igst: 18,
      }],
    }],
    b2cLargeInvoices: [],
    b2cOthersSummary: [{
      placeOfSupply: '29',
      supplierGstin: '27ABCDE1234F1Z5',
      supplyType: 'INTER',
      rate: 5,
      invoiceCount: 2,
      taxableValue: 200,
      cgst: 0,
      sgst: 0,
      igst: 10,
      totalTax: 10,
    }],
    unclassifiedInvoices: [],
    hsnSummarySplitBySupplyType: true,
    hsnB2bSummary: [],
    hsnB2cSummary: [],
    issues: [],
  }, manualEntries);

  assert.ok(workbook.SheetNames.includes('Instructions'));
  assert.ok(workbook.SheetNames.includes('Section Checklist'));
  assert.ok(workbook.SheetNames.includes('HSN Summary B2B'));
  assert.equal(GSTR1_MANUAL_TEMPLATES.length, 26);
  assert.ok(GSTR1_MANUAL_TEMPLATES.every(({ sheet }) => workbook.SheetNames.includes(sheet)));
  assert.ok([
    '4A-6C B2B Flags',
    '5A-5B B2CL Flags',
    '7 B2CS Cess',
    '6A Exports',
    '6B SEZ Supplies',
    '6C Deemed Exports',
    '8 Nil Exempt NonGST',
    '9B CDNR Registered',
    '9B CDNUR Unreg Export',
    '12 HSN Portal Data',
    '11A Advances',
    '11B Advance Adjustment',
    '13 Documents Issued',
    '14 ECO TCS',
    '14 ECO 9(5)',
    '15 Supplies 9(5)',
    '9A Amended B2B',
    '9A Amended B2CL',
    '9A Amended Export',
    '9C Amended CDNR',
    '9C Amended CDNUR',
    '10 Amended B2CS',
    '11A Amended Advance',
    '11B Amended Advance Adj',
    '14A Amended ECO',
    '15A Amended 9(5)',
  ].every((sheet) => workbook.SheetNames.includes(sheet)));
  assert.ok(workbook.SheetNames.every((name) => name.length <= 31));

  const [b2bRow] = XLSX.utils.sheet_to_json(workbook.Sheets.B2B, { defval: '' });
  assert.equal(b2bRow.Invoice_No, 'INV2611001ABC1234');
  assert.equal(b2bRow.Place_of_Supply, '29');
  assert.equal(b2bRow.Portal_Table, '4B');
  assert.equal(b2bRow.Reverse_Charge, 'Yes');
  assert.equal(b2bRow.B2B_Flags_Entry_Available, true);
  assert.equal(b2bRow.Cess, '');

  const exportHeaders = XLSX.utils.sheet_to_json(workbook.Sheets['6A Exports'], { header: 1 })[0];
  assert.ok(exportHeaders.includes('Shipping_Bill_No'));
  assert.ok(exportHeaders.includes('GST_Payment_Option'));
  const [exportEntry] = XLSX.utils.sheet_to_json(workbook.Sheets['6A Exports']);
  assert.equal(exportEntry.Shipping_Bill_No, '1234567');
  const [b2csRow] = XLSX.utils.sheet_to_json(workbook.Sheets['B2C Others']);
  assert.equal(b2csRow.Cess, 2);
  const [hsnEntry] = XLSX.utils.sheet_to_json(workbook.Sheets['12 HSN Portal Data']);
  assert.equal(hsnEntry.GST_UQC, 'PCS');

  const serialized = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
  const reopened = XLSX.read(serialized, { type: 'buffer' });
  assert.ok(reopened.SheetNames.includes('15A Amended 9(5)'));
});
