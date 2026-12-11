import * as XLSX from 'xlsx';

const manualTemplates = [
  {
    key: 'b2b_flags',
    sheet: '4A-6C B2B Flags',
    section: '4A/4B/4C and 6B/6C - B2B supply flags',
    columns: ['Invoice_No', 'Supplier_GSTIN', 'Recipient_GSTIN', 'Portal_Table', 'Reverse_Charge', 'SEZ_Supply_Type', 'Deemed_Export', 'UIN', 'Differential_Rate_Eligibility', 'Tax_Rate', 'GST_UQC', 'Cess', 'Notes'],
  },
  {
    key: 'b2cl_flags',
    sheet: '5A-5B B2CL Flags',
    section: '5A/5B - B2C large rate and cess details',
    columns: ['Invoice_No', 'Supplier_GSTIN', 'Place_of_Supply', 'Differential_Rate_Eligibility', 'Tax_Rate', 'GST_UQC', 'Cess', 'Notes'],
  },
  {
    key: 'b2cs_cess',
    sheet: '7 B2CS Cess',
    section: '7 - B2C others cess by place of supply and rate',
    columns: ['Place_of_Supply', 'Tax_Rate', 'Cess', 'Notes'],
  },
  {
    key: 'exports',
    sheet: '6A Exports',
    section: '6A - Export invoices',
    columns: ['Supplier_GSTIN', 'Invoice_No', 'Invoice_Date', 'Port_Code', 'Shipping_Bill_No', 'Shipping_Bill_Date', 'Invoice_Value', 'GST_Payment_Option', 'Tax_Rate', 'Taxable_Value', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'sez_supplies',
    sheet: '6B SEZ Supplies',
    section: '6B - SEZ supplies',
    columns: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Invoice_No', 'Invoice_Date', 'Invoice_Value', 'Place_of_Supply', 'SEZ_Payment_Status', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'deemed_exports',
    sheet: '6C Deemed Exports',
    section: '6C - Deemed exports',
    columns: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Invoice_No', 'Invoice_Date', 'Invoice_Value', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'nil_exempt_non_gst',
    sheet: '8 Nil Exempt NonGST',
    section: '8 - Nil-rated, exempt and non-GST supplies',
    columns: ['Supply_Type', 'Recipient_Type', 'Nil_Rated_Value', 'Exempt_Value', 'Non_GST_Value', 'Notes'],
  },
  {
    key: 'cdnr_registered',
    sheet: '9B CDNR Registered',
    section: '9B - Credit/debit notes to registered recipients',
    columns: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Recipient_Name', 'Note_No', 'Note_Date', 'Note_Type', 'Original_Invoice_No', 'Original_Invoice_Date', 'Note_Value', 'Place_of_Supply', 'Reverse_Charge', 'SEZ_or_Deemed_Export', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'cdnur_unregistered',
    sheet: '9B CDNUR Unreg Export',
    section: '9B - Credit/debit notes to unregistered recipients and exports',
    columns: ['Supplier_GSTIN', 'Recipient_Type', 'Note_No', 'Note_Date', 'Note_Type', 'Original_Invoice_No', 'Original_Invoice_Date', 'Note_Value', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'advances_received',
    sheet: '11A Advances',
    section: '11A - Tax liability on advances received',
    columns: ['Place_of_Supply', 'Supply_Type', 'Tax_Rate', 'Gross_Advance_Received', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'advance_adjustment',
    sheet: '11B Advance Adjustment',
    section: '11B - Adjustment of advances',
    columns: ['Place_of_Supply', 'Supply_Type', 'Tax_Rate', 'Gross_Advance_Adjusted_Excluding_Tax', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'hsn_summary',
    sheet: '12 HSN Portal Data',
    section: '12 - Portal-ready HSN summary and GST UQC',
    columns: ['Supply_Category', 'HSN_SAC', 'Description', 'GST_UQC', 'Quantity', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'documents_issued',
    sheet: '13 Documents Issued',
    section: '13 - Documents issued',
    columns: ['Document_Type', 'Series_From', 'Series_To', 'Total_Documents', 'Cancelled_Documents', 'Net_Issued_Documents', 'Notes'],
  },
  {
    key: 'eco_tcs',
    sheet: '14 ECO TCS',
    section: '14 - Supplies through e-commerce operators, section 52 TCS',
    columns: ['ECO_GSTIN', 'Net_Taxable_Supplies', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'eco_9_5',
    sheet: '14 ECO 9(5)',
    section: '14 - Supplies through e-commerce operators, section 9(5)',
    columns: ['ECO_GSTIN', 'Net_Taxable_Supplies', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'section_9_5',
    sheet: '15 Supplies 9(5)',
    section: '15 - Supplies under section 9(5)',
    columns: ['Supply_Category', 'Supplier_GSTIN', 'Recipient_GSTIN', 'Document_No', 'Document_Date', 'Total_Value', 'Place_of_Supply', 'HSN_SAC', 'Description', 'Quantity', 'GST_UQC', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'amended_b2b',
    sheet: '9A Amended B2B',
    section: '9A - Amendments to B2B invoices',
    columns: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Recipient_GSTIN', 'Place_of_Supply', 'Supply_Flags_To_Confirm', 'Revised_Invoice_Value', 'Tax_Rate', 'Taxable_Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'amended_b2cl',
    sheet: '9A Amended B2CL',
    section: '9A - Amendments to B2C large invoices',
    columns: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Original_Place_of_Supply', 'Revised_Invoice_Value', 'Tax_Rate', 'Taxable_Value', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'amended_exports',
    sheet: '9A Amended Export',
    section: '9A - Amendments to export invoices',
    columns: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Port_Code', 'Shipping_Bill_No', 'Shipping_Bill_Date', 'GST_Payment_Option', 'Invoice_Value', 'Tax_Rate', 'Taxable_Value', 'IGST', 'Cess', 'Notes'],
  },
  {
    key: 'amended_cdnr',
    sheet: '9C Amended CDNR',
    section: '9C - Amendments to registered credit/debit notes',
    columns: ['Original_Financial_Year', 'Original_Note_No', 'Original_Note_Date', 'Revised_Note_No', 'Revised_Note_Date', 'Recipient_GSTIN', 'Note_Type', 'Note_Value', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_cdnur',
    sheet: '9C Amended CDNUR',
    section: '9C - Amendments to unregistered credit/debit notes',
    columns: ['Original_Financial_Year', 'Original_Note_No', 'Original_Note_Date', 'Revised_Note_No', 'Revised_Note_Date', 'Recipient_Type', 'Note_Type', 'Note_Value', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_b2cs',
    sheet: '10 Amended B2CS',
    section: '10 - Amendments to B2C others',
    columns: ['Original_Financial_Year', 'Original_Return_Period', 'Original_Place_of_Supply', 'Tax_Rate', 'Original_Taxable_Value', 'Revised_Taxable_Value', 'Taxable_Value_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_advances',
    sheet: '11A Amended Advance',
    section: '11A - Amendments to advance tax liability',
    columns: ['Original_Financial_Year', 'Original_Return_Period', 'Place_of_Supply', 'Tax_Rate', 'Revised_Gross_Advance', 'Gross_Advance_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_advance_adjustment',
    sheet: '11B Amended Advance Adj',
    section: '11B - Amendments to advance adjustments',
    columns: ['Original_Financial_Year', 'Original_Return_Period', 'Place_of_Supply', 'Tax_Rate', 'Revised_Gross_Advance_Adjusted', 'Gross_Advance_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_eco',
    sheet: '14A Amended ECO',
    section: '14A - Amendments to e-commerce operator supplies',
    columns: ['Original_Financial_Year', 'Original_Return_Period', 'ECO_GSTIN', 'Liability_Type_TCS_or_9_5', 'Revised_Net_Taxable_Supplies', 'Taxable_Value_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
  {
    key: 'amended_section_9_5',
    sheet: '15A Amended 9(5)',
    section: '15A - Amendments to section 9(5) supplies',
    columns: ['Original_Financial_Year', 'Original_Return_Period', 'Supply_Category', 'Original_Document_No', 'Revised_Document_No', 'Recipient_GSTIN', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value_Difference', 'CGST_Difference', 'SGST_Difference', 'IGST_Difference', 'Cess_Difference', 'Notes'],
  },
];

const requiredFieldsBySection = {
  b2b_flags: ['Invoice_No', 'Supplier_GSTIN', 'Recipient_GSTIN', 'Portal_Table', 'Tax_Rate'],
  b2cl_flags: ['Invoice_No', 'Supplier_GSTIN', 'Place_of_Supply', 'Differential_Rate_Eligibility', 'Tax_Rate'],
  b2cs_cess: ['Place_of_Supply', 'Tax_Rate', 'Cess'],
  exports: ['Supplier_GSTIN', 'Invoice_No', 'Invoice_Date', 'Invoice_Value', 'GST_Payment_Option', 'Tax_Rate', 'Taxable_Value'],
  sez_supplies: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Invoice_No', 'Invoice_Date', 'Invoice_Value', 'SEZ_Payment_Status', 'Tax_Rate', 'Taxable_Value'],
  deemed_exports: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Invoice_No', 'Invoice_Date', 'Invoice_Value', 'Tax_Rate', 'Taxable_Value'],
  nil_exempt_non_gst: ['Supply_Type', 'Recipient_Type'],
  cdnr_registered: ['Supplier_GSTIN', 'Recipient_GSTIN', 'Note_No', 'Note_Date', 'Note_Type', 'Note_Value', 'Tax_Rate', 'Taxable_Value'],
  cdnur_unregistered: ['Supplier_GSTIN', 'Recipient_Type', 'Note_No', 'Note_Date', 'Note_Type', 'Note_Value', 'Tax_Rate', 'Taxable_Value'],
  advances_received: ['Place_of_Supply', 'Supply_Type', 'Tax_Rate', 'Gross_Advance_Received'],
  advance_adjustment: ['Place_of_Supply', 'Supply_Type', 'Tax_Rate', 'Gross_Advance_Adjusted_Excluding_Tax'],
  hsn_summary: ['Supply_Category', 'HSN_SAC', 'GST_UQC', 'Quantity', 'Tax_Rate', 'Taxable_Value'],
  documents_issued: ['Document_Type', 'Series_From', 'Series_To', 'Total_Documents', 'Cancelled_Documents', 'Net_Issued_Documents'],
  eco_tcs: ['ECO_GSTIN', 'Net_Taxable_Supplies'],
  eco_9_5: ['ECO_GSTIN', 'Net_Taxable_Supplies'],
  section_9_5: ['Supply_Category', 'Supplier_GSTIN', 'Document_No', 'Document_Date', 'Total_Value', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value'],
  amended_b2b: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Recipient_GSTIN', 'Tax_Rate', 'Taxable_Value'],
  amended_b2cl: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Original_Place_of_Supply', 'Tax_Rate', 'Taxable_Value'],
  amended_exports: ['Original_Financial_Year', 'Original_Invoice_No', 'Original_Invoice_Date', 'Revised_Invoice_No', 'Revised_Invoice_Date', 'Invoice_Value', 'GST_Payment_Option', 'Tax_Rate', 'Taxable_Value'],
  amended_cdnr: ['Original_Financial_Year', 'Original_Note_No', 'Original_Note_Date', 'Revised_Note_No', 'Revised_Note_Date', 'Recipient_GSTIN', 'Note_Type', 'Tax_Rate', 'Taxable_Value_Difference'],
  amended_cdnur: ['Original_Financial_Year', 'Original_Note_No', 'Original_Note_Date', 'Revised_Note_No', 'Revised_Note_Date', 'Recipient_Type', 'Note_Type', 'Tax_Rate', 'Taxable_Value_Difference'],
  amended_b2cs: ['Original_Financial_Year', 'Original_Return_Period', 'Original_Place_of_Supply', 'Tax_Rate', 'Taxable_Value_Difference'],
  amended_advances: ['Original_Financial_Year', 'Original_Return_Period', 'Place_of_Supply', 'Tax_Rate', 'Gross_Advance_Difference'],
  amended_advance_adjustment: ['Original_Financial_Year', 'Original_Return_Period', 'Place_of_Supply', 'Tax_Rate', 'Gross_Advance_Difference'],
  amended_eco: ['Original_Financial_Year', 'Original_Return_Period', 'ECO_GSTIN', 'Liability_Type_TCS_or_9_5', 'Taxable_Value_Difference'],
  amended_section_9_5: ['Original_Financial_Year', 'Original_Return_Period', 'Supply_Category', 'Original_Document_No', 'Revised_Document_No', 'Place_of_Supply', 'Tax_Rate', 'Taxable_Value_Difference'],
};

const addJsonSheet = (workbook, name, rows, emptyMessage) => {
  const sheet = rows.length
    ? XLSX.utils.json_to_sheet(rows)
    : XLSX.utils.aoa_to_sheet([[emptyMessage]]);
  XLSX.utils.book_append_sheet(workbook, sheet, name);
};

const addTemplateSheet = (workbook, template, entries) => {
  const sectionEntries = entries
    .filter((entry) => entry.section === template.key)
    .map((entry) => [entry.id, ...template.columns.map((column) => entry.values?.[column] ?? '')]);
  const columns = ['Application_Record_ID', ...template.columns];
  const sheet = XLSX.utils.aoa_to_sheet([columns, ...sectionEntries]);
  sheet['!cols'] = columns.map((column) => ({ wch: Math.min(Math.max(column.length + 2, 16), 32) }));
  XLSX.utils.book_append_sheet(workbook, sheet, template.sheet);
};

const toHsnRows = (rows = []) => rows.map((entry) => ({
  Supplier_GSTIN: entry.supplierGstin,
  HSN_SAC: entry.hsn,
  Description: entry.description,
  App_Invoice_Unit: entry.unit,
  GST_UQC_Confirm_From_Portal_List: '',
  Quantity: entry.quantity,
  Tax_Rate: entry.rate,
  Taxable_Value: entry.taxableValue,
  CGST: entry.cgst,
  SGST: entry.sgst,
  IGST: entry.igst,
  Cess: '',
}));

const toInvoiceRows = (invoices = [], isB2B = false, manualEntries = []) => invoices.map((invoice) => {
  const flagSection = isB2B ? 'b2b_flags' : 'b2cl_flags';
  const matchingFlags = manualEntries.filter((entry) => (
    entry.section === flagSection
    && entry.values?.Invoice_No === invoice.invoiceNo
    && entry.values?.Supplier_GSTIN === invoice.supplierGstin
    && (isB2B
      ? entry.values?.Recipient_GSTIN === invoice.buyerGstin
      : entry.values?.Place_of_Supply === invoice.placeOfSupply)
  ));
  const flags = matchingFlags[0]?.values || {};
  const cess = matchingFlags.reduce((total, entry) => total + Number(entry.values?.Cess || 0), 0);

  return {
    Invoice_No: invoice.invoiceNo,
    Invoice_Date: invoice.date,
    Supplier_GSTIN: invoice.supplierGstin,
    ...(isB2B ? {
      Recipient_GSTIN: invoice.buyerGstin,
      Recipient_Name: invoice.buyerName,
      Portal_Table: flags.Portal_Table || '',
      Reverse_Charge: flags.Reverse_Charge || '',
      SEZ_Supply_Type: flags.SEZ_Supply_Type || '',
      Deemed_Export: flags.Deemed_Export || '',
      UIN: flags.UIN || '',
      Differential_Rate_Eligibility: flags.Differential_Rate_Eligibility || '',
      B2B_Flags_Entry_Available: Boolean(Object.keys(flags).length),
    } : {
      Buyer_Name: invoice.buyerName,
      Differential_Rate_Eligibility: flags.Differential_Rate_Eligibility || '',
      B2CL_Flags_Entry_Available: Boolean(Object.keys(flags).length),
    }),
    Place_of_Supply: invoice.placeOfSupply,
    Supply_Type: invoice.supplyType,
    Taxable_Value: invoice.taxableValue,
    CGST: invoice.cgst,
    SGST: invoice.sgst,
    IGST: invoice.igst,
    Cess: cess || '',
    Invoice_Value: invoice.invoiceValue,
  };
});

const toLineRows = (invoices = [], isB2B = false, manualEntries = []) => invoices.flatMap((invoice) => (
  (invoice.items || []).map((line) => {
      const flagSection = isB2B ? 'b2b_flags' : 'b2cl_flags';
      const matchingFlags = manualEntries.filter((entry) => (
        entry.section === flagSection
        && entry.values?.Invoice_No === invoice.invoiceNo
        && Number(entry.values?.Tax_Rate) === Number(line.rate)
        && entry.values?.Supplier_GSTIN === invoice.supplierGstin
        && (isB2B
          ? entry.values?.Recipient_GSTIN === invoice.buyerGstin
          : entry.values?.Place_of_Supply === invoice.placeOfSupply)
      ));
      const flags = matchingFlags[0]?.values || {};
      const cess = matchingFlags.reduce((total, entry) => total + Number(entry.values?.Cess || 0), 0);
      return {
        Invoice_No: invoice.invoiceNo,
        Invoice_Date: invoice.date,
        Supplier_GSTIN: invoice.supplierGstin,
        ...(isB2B ? {
          Recipient_GSTIN: invoice.buyerGstin,
          Portal_Table: flags.Portal_Table || '',
          Reverse_Charge: flags.Reverse_Charge || '',
          SEZ_Supply_Type: flags.SEZ_Supply_Type || '',
          Deemed_Export: flags.Deemed_Export || '',
          UIN: flags.UIN || '',
        } : { Place_of_Supply: invoice.placeOfSupply }),
        Description: line.description,
        HSN_SAC: line.hsn,
        Quantity: line.quantity,
        App_Invoice_Unit: line.unit,
        GST_UQC_Confirm_From_Portal_List: flags.GST_UQC || '',
        Tax_Rate: line.rate,
        Taxable_Value: line.taxableValue,
        CGST: line.cgst,
        SGST: line.sgst,
        IGST: line.igst,
        Cess: cess || '',
      };
  })
));

export const GSTR1_MANUAL_TEMPLATES = manualTemplates.map((template) => ({
  ...template,
  requiredFields: requiredFieldsBySection[template.key] || [],
}));

export const buildGstr1WorkingPaper = (report, manualEntries = []) => {
  const workbook = XLSX.utils.book_new();
  const totals = report.totals || {};
  const b2bRows = toInvoiceRows(report.b2bInvoices, true, manualEntries);
  const b2cLargeRows = toInvoiceRows(report.b2cLargeInvoices, false, manualEntries);
  const b2cOthersRows = (report.b2cOthersSummary || []).map((row) => {
    const cess = manualEntries
      .filter((entry) => (
        entry.section === 'b2cs_cess'
        && entry.values?.Place_of_Supply === row.placeOfSupply
        && Number(entry.values?.Tax_Rate) === Number(row.rate)
      ))
      .reduce((total, entry) => total + Number(entry.values?.Cess || 0), 0);
    return {
      Place_of_Supply: row.placeOfSupply,
      Supplier_GSTIN: row.supplierGstin,
      Supply_Type: row.supplyType,
      Tax_Rate: row.rate,
      Invoice_Count: row.invoiceCount,
      Taxable_Value: row.taxableValue,
      CGST: row.cgst,
      SGST: row.sgst,
      IGST: row.igst,
      Cess: cess || '',
      Total_Tax: row.totalTax,
    };
  });
  const unclassifiedRows = (report.unclassifiedInvoices || []).map((invoice) => ({
    Invoice_No: invoice.invoiceNo,
    Invoice_Date: invoice.date,
    Supplier_GSTIN: invoice.supplierGstin,
    Buyer_Name: invoice.buyerName,
    Buyer_GSTIN: invoice.buyerGstin,
    Place_of_Supply: invoice.placeOfSupply,
    Invoice_Value: invoice.invoiceValue,
    Classification_Issue: invoice.classificationIssue,
  }));
  const checklistRows = [
    { Portal_Section: '4A/4B/4C, 6B/6C - B2B', Workbook_Sheet: 'B2B', Data_Source: 'Invoice snapshot', Completion: 'Review supply flags and route each document to the correct portal table' },
    { Portal_Section: '5A/5B - B2C Large', Workbook_Sheet: 'B2C Large', Data_Source: 'Invoice snapshot', Completion: 'Confirm classification, POS, rates, cess and invoice values' },
    { Portal_Section: '7 - B2C Others', Workbook_Sheet: 'B2C Others', Data_Source: 'Invoice aggregate', Completion: 'Confirm aggregation, rates, POS and cess' },
    ...manualTemplates.map((template) => ({
      Portal_Section: template.section,
      Workbook_Sheet: template.sheet,
      Data_Source: `${manualEntries.filter((entry) => entry.section === template.key).length} saved application entry/entries`,
      Completion: manualEntries.some((entry) => entry.section === template.key)
        ? 'Review saved entries, complete missing facts and reconcile with portal'
        : 'Enter applicable details or confirm not applicable; do not assume zero',
    })),
    {
      Portal_Section: '12 - HSN summary',
      Workbook_Sheet: report.hsnSummarySplitBySupplyType ? 'HSN Summary B2B / B2C' : 'HSN Summary',
      Data_Source: 'Invoice item snapshot',
      Completion: 'Confirm HSN, GST UQC, cess and applicable turnover-based HSN digit requirement',
    },
    { Portal_Section: 'Return portal checks', Workbook_Sheet: 'Review Checks', Data_Source: 'Invoice validation', Completion: 'Resolve all blockers and reconcile portal-generated summary before filing' },
  ];

  addJsonSheet(workbook, 'Summary', [{
    Return_Period: report.period,
    Supplier_GSTINs: (report.supplierGstins || []).join(', '),
    Active_GST_Invoices: report.invoiceCount,
    B2B_Invoices: report.b2bInvoiceCount,
    B2C_Large_Invoices: report.b2cLargeInvoiceCount,
    B2C_Others_Invoices: report.b2cOthersInvoiceCount,
    Unclassified_Invoices: report.unclassifiedInvoiceCount,
    Taxable_Value: totals.taxableValue,
    CGST: totals.cgst,
    SGST: totals.sgst,
    IGST: totals.igst,
    Total_Tax: totals.totalTax,
    Invoice_Value: totals.invoiceValue,
    Saved_Additional_Entries: manualEntries.length,
    Filing_Status: 'Not filed by this application',
    Workbook_Limit: 'Review and manual-entry working paper only; not a GST Portal upload file.',
  }], 'No invoice data for this period');

  addJsonSheet(workbook, 'Instructions', [
    { Step: 1, Action: 'Confirm the supplier GSTIN and return period.', Detail: 'Prepare a separate return for each GST registration. Use a quarterly period only when eligible/enrolled.' },
    { Step: 2, Action: 'Resolve every blocker in Review Checks and review all source invoice tabs.', Detail: 'Historical invoices without stored buyer GSTIN/POS or other facts are not inferred from current customer profiles.' },
    { Step: 3, Action: 'Use Capture additional return details in the application and review the Section Checklist.', Detail: 'Saved records appear on the corresponding workbook tabs. Edit saved facts in the application; edits made only in the downloaded workbook do not sync back.' },
    { Step: 4, Action: 'Check every relevant section, including sections with no saved entries.', Detail: 'No entries means data has not been captured; it does not mean nil, exempt, zero, or not applicable.' },
    { Step: 5, Action: 'Reconcile returns, amendments, advances, e-commerce supplies and document series.', Detail: 'A sales return is not automatically a GST credit note. Use the actual issued note and tax details.' },
    { Step: 6, Action: 'Verify HSN/SAC, GST UQC, rates, cess and current portal requirements.', Detail: 'App invoice units are informational only and are not mapped to GST UQC.' },
    { Step: 7, Action: 'Enter/validate data on the GST Portal and reconcile its generated summary before filing.', Detail: 'This workbook cannot be uploaded to the GST Portal and does not submit or file GSTR-1.' },
    { Step: 8, Action: 'Use the official GST Portal manual and get professional review where needed.', Detail: 'https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm' },
  ], '');

  addJsonSheet(workbook, 'Section Checklist', checklistRows, '');
  addJsonSheet(workbook, 'B2B', b2bRows, 'No B2B invoices');
  addJsonSheet(workbook, 'B2B Lines', toLineRows(report.b2bInvoices, true, manualEntries), 'No B2B invoice lines');
  addJsonSheet(workbook, 'B2C Large', b2cLargeRows, 'No B2C Large invoices');
  addJsonSheet(workbook, 'B2C Large Lines', toLineRows(report.b2cLargeInvoices, false, manualEntries), 'No B2C Large invoice lines');
  addJsonSheet(workbook, 'B2C Others', b2cOthersRows, 'No B2C Others summary rows');
  addJsonSheet(workbook, 'Unclassified', unclassifiedRows, 'No unclassified invoices');
  if (report.hsnSummarySplitBySupplyType) {
    addJsonSheet(workbook, 'HSN Summary B2B', toHsnRows(report.hsnB2bSummary), 'No B2B HSN summary data');
    addJsonSheet(workbook, 'HSN Summary B2C', toHsnRows(report.hsnB2cSummary), 'No B2C HSN summary data');
  } else {
    addJsonSheet(workbook, 'HSN Summary', toHsnRows(report.hsnSummary), 'No HSN summary data');
  }
  addJsonSheet(workbook, 'Review Checks', (report.issues || []).map((issue) => ({
    Severity: issue.severity,
    Check: issue.code,
    Details: issue.message,
  })), 'No data validation issues found');

  manualTemplates.forEach((template) => addTemplateSheet(workbook, template, manualEntries));
  return workbook;
};
