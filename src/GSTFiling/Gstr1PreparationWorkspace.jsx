import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { API_ENDPOINTS, apiFetch } from '../Config/api';
import { buildGstr1WorkingPaper, GSTR1_MANUAL_TEMPLATES } from './gstr1WorkingPaper';
import Gstr1ManualEntryManager from './Gstr1ManualEntryManager';
import './Gstr1PreparationWorkspace.css';

const getCurrentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const getCurrentQuarter = () => {
  const now = new Date();
  return `${now.getFullYear()}-Q${Math.floor(now.getMonth() / 3) + 1}`;
};

const getQuarterOptions = () => {
  const now = new Date();
  const currentQuarter = now.getFullYear() * 4 + Math.floor(now.getMonth() / 3);
  return Array.from({ length: 20 }, (_, index) => {
    const quarterValue = currentQuarter - (19 - index);
    const year = Math.floor(quarterValue / 4);
    const quarter = (quarterValue % 4) + 1;
    return `${year}-Q${quarter}`;
  });
};

const formatCurrency = (value) => `₹${Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
};

const Gstr1HsnTable = ({ title, rows }) => (
  <div className="gstr1-hsn-section">
    <h3>{title}</h3>
    <div className="gstr1-table-scroll">
      <table className="gstr1-table">
        <thead>
          <tr><th>Supplier GSTIN</th><th>HSN/SAC</th><th>Description</th><th>Invoice unit</th><th>Quantity</th><th>Rate</th><th>Taxable value</th><th>Tax</th></tr>
        </thead>
        <tbody>
          {rows.map((entry) => (
            <tr key={`${entry.supplierGstin}-${entry.hsn}-${entry.unit}-${entry.rate}`}>
              <td data-label="Supplier GSTIN">{entry.supplierGstin || '—'}</td>
              <td data-label="HSN/SAC">{entry.hsn}</td>
              <td data-label="Description">{entry.description || '—'}</td>
              <td data-label="Invoice unit">{entry.unit || '—'}</td>
              <td data-label="Quantity">{entry.quantity}</td>
              <td data-label="Rate">{Number(entry.rate || 0)}%</td>
              <td data-label="Taxable value">{formatCurrency(entry.taxableValue)}</td>
              <td data-label="Tax">{formatCurrency(Number(entry.cgst || 0) + Number(entry.sgst || 0) + Number(entry.igst || 0))}</td>
            </tr>
          ))}
          {!rows.length && (
            <tr><td className="gstr1-empty" colSpan="8">No HSN/SAC line data available.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  </div>
);

const Gstr1PreparationWorkspace = () => {
  const [frequency, setFrequency] = useState('monthly');
  const [period, setPeriod] = useState(getCurrentMonth);
  const [report, setReport] = useState(null);
  const [manualEntries, setManualEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] = useState('b2b');

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const loadReport = async () => {
      setLoading(true);
      setError('');
      setReport(null);
      setManualEntries([]);
      try {
        const [reportResponse, entriesResponse] = await Promise.all([
          apiFetch(API_ENDPOINTS.gstr1Prepare(period), { signal: controller.signal }),
          apiFetch(API_ENDPOINTS.gstr1ManualEntriesByPeriod(period), { signal: controller.signal }),
        ]);
        if (!reportResponse.ok) {
          const payload = await reportResponse.json().catch(() => ({}));
          throw new Error(payload.message || `Could not prepare GSTR-1 (${reportResponse.status}).`);
        }
        if (!entriesResponse.ok) {
          const payload = await entriesResponse.json().catch(() => ({}));
          throw new Error(payload.message || `Could not load additional GSTR-1 entries (${entriesResponse.status}).`);
        }
        const [payload, entryPayload] = await Promise.all([
          reportResponse.json(),
          entriesResponse.json(),
        ]);
        if (active) {
          setReport(payload);
          setManualEntries(entryPayload);
        }
      } catch (loadError) {
        if (active && loadError.name !== 'AbortError') {
          setReport(null);
          setError(loadError.message || 'Could not load GSTR-1 data. Please try again.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadReport();
    return () => {
      active = false;
      controller.abort();
    };
  }, [period, refreshKey]);

  const periodOptions = useMemo(
    () => (frequency === 'quarterly' ? getQuarterOptions() : null),
    [frequency],
  );
  const activeRows = report?.[{
    b2b: 'b2bInvoices',
    b2cLarge: 'b2cLargeInvoices',
    b2cOthers: 'b2cOthersSummary',
    unclassified: 'unclassifiedInvoices',
  }[activeSection]] || [];
  const issues = report?.issues || [];
  const blockers = issues.filter((issue) => issue.severity === 'BLOCKER');
  const warnings = issues.filter((issue) => issue.severity === 'REVIEW');
  const totals = report?.totals || {};

  const changeFrequency = (nextFrequency) => {
    if (nextFrequency === frequency) return;
    setFrequency(nextFrequency);
    setPeriod(nextFrequency === 'quarterly' ? getCurrentQuarter() : getCurrentMonth());
  };

  const exportWorkingPaper = () => {
    if (!report) return;
    const workbook = buildGstr1WorkingPaper(report, manualEntries);
    XLSX.writeFile(workbook, `GSTR-1-working-paper-${report.period}.xlsx`);
  };

  const openPortal = () => {
    window.open('https://www.gst.gov.in/', '_blank', 'noopener,noreferrer');
  };

  return (
    <main className="gstr1-workspace">
      <header className="gstr1-header">
        <div>
          <p className="gstr1-eyebrow">GST returns</p>
          <h1>Prepare GSTR-1</h1>
          <p>Review outward supplies and tax totals before completing your return on the GST portal.</p>
        </div>
        <div className="gstr1-controls">
          <label>
            <span>Filing frequency</span>
            <select value={frequency} onChange={(event) => changeFrequency(event.target.value)}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly (if enrolled in QRMP)</option>
            </select>
          </label>
          <label>
            <span>Return period</span>
            {frequency === 'monthly' ? (
              <input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
            ) : (
              <select value={period} onChange={(event) => setPeriod(event.target.value)}>
                {periodOptions.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            )}
          </label>
          <button type="button" className="gstr1-button gstr1-button--secondary" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <div className="gstr1-disclaimer" role="note">
        <strong>Working paper only.</strong> The workbook includes app-backed invoice data and blank templates for other GSTR-1 sections. It is not a GST Portal upload file and does not file or submit your return. Complete applicable sections and verify the portal summary before filing.
      </div>

      {error && (
        <section className="gstr1-error" role="alert">
          <p>{error}</p>
          <button type="button" className="gstr1-button gstr1-button--secondary" onClick={() => setRefreshKey((key) => key + 1)}>
            Try again
          </button>
        </section>
      )}

      {loading && !report ? (
        <div className="gstr1-loading" role="status">Preparing your invoice-backed return preview…</div>
      ) : report && (
        <>
          <section className="gstr1-summary">
            <div className="gstr1-status-card">
              <span>Preparation status</span>
              <strong className={`gstr1-status ${blockers.length ? 'gstr1-status--blocked' : 'gstr1-status--review'}`}>
                {blockers.length ? 'Needs attention' : 'Manual review required'}
              </strong>
              <small>{blockers.length ? `${blockers.length} blocking check(s)` : 'Complete applicable templates and reconcile on the GST Portal'}</small>
            </div>
            <div className="gstr1-stat-card">
              <span>Taxable value</span>
              <strong>{formatCurrency(totals.taxableValue)}</strong>
              <small>{report.period}</small>
            </div>
            <div className="gstr1-stat-card">
              <span>Total tax</span>
              <strong>{formatCurrency(totals.totalTax)}</strong>
              <small>CGST {formatCurrency(totals.cgst)} · SGST {formatCurrency(totals.sgst)} · IGST {formatCurrency(totals.igst)}</small>
            </div>
            <div className="gstr1-stat-card">
              <span>Invoice value</span>
              <strong>{formatCurrency(totals.invoiceValue)}</strong>
              <small>
                {report.b2bInvoiceCount} B2B · {report.b2cInvoiceCount} B2C total
                {' '}({report.b2cLargeInvoiceCount} large · {report.b2cOthersInvoiceCount} others)
                {report.unclassifiedInvoiceCount > 0 && ` · ${report.unclassifiedInvoiceCount} unclassified`}
              </small>
            </div>
          </section>

          <section className="gstr1-checks">
            <div className="gstr1-section-heading">
              <div>
                <h2>Review before filing</h2>
                <p>Checks are based on data currently recorded in your invoices.</p>
              </div>
              <span className={blockers.length ? 'gstr1-pill gstr1-pill--blocked' : 'gstr1-pill gstr1-pill--ready'}>
                {blockers.length ? 'Action required' : 'No blocking checks'}
              </span>
            </div>
            {issues.length ? (
              <ul>
                {issues.map((issue, index) => (
                  <li className={`gstr1-issue gstr1-issue--${issue.severity.toLowerCase()}`} key={`${issue.code}-${index}`}>
                    <strong>{issue.severity === 'BLOCKER' ? 'Fix' : issue.severity === 'REVIEW' ? 'Review' : 'Info'}</strong>
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="gstr1-no-issues">No blocking checks were found in the invoice data.</p>
            )}
            {warnings.length > 0 && <p className="gstr1-review-note">B2C grouping assumes no buyer GSTIN was provided. Confirm buyer registration before filing.</p>}
            <p className="gstr1-coverage-note">{report.coverageNote}</p>
          </section>

          <section className="gstr1-data-panel gstr1-manual-sections">
            <div className="gstr1-section-heading">
              <div>
                <h2>Additional GSTR-1 sections</h2>
                <p>These details are not stored in the invoice records. The workbook includes a separate entry sheet for each section.</p>
              </div>
            </div>
            <details>
              <summary>{GSTR1_MANUAL_TEMPLATES.length} manual-entry worksheets included</summary>
              <ul>
                {GSTR1_MANUAL_TEMPLATES.map((template) => (
                  <li key={template.sheet}>{template.section}</li>
                ))}
              </ul>
            </details>
            <p className="gstr1-review-note">A blank template does not mean zero or not applicable. Check business records for every section, including nil/exempt supplies, returns/credit notes, advances, e-commerce, amendments and document series.</p>
          </section>

          <Gstr1ManualEntryManager
            key={period}
            period={period}
            entries={manualEntries}
            loading={loading}
            onSaved={(savedEntry) => setManualEntries((current) => [
              ...current.filter((entry) => entry.id !== savedEntry.id),
              savedEntry,
            ].sort((left, right) => left.section.localeCompare(right.section) || left.id - right.id))}
            onDeleted={(deletedId) => setManualEntries((current) => current.filter((entry) => entry.id !== deletedId))}
          />

          <section className="gstr1-data-panel">
            <div className="gstr1-section-heading">
              <div>
                <h2>Outward supplies</h2>
                <p>{report.fromDate} to {report.toDate} · Cancelled invoices are excluded.</p>
              </div>
              <div className="gstr1-actions">
                <button type="button" className="gstr1-button gstr1-button--secondary" onClick={exportWorkingPaper}>
                  Download GSTR-1 working paper
                </button>
                <button type="button" className="gstr1-button gstr1-button--primary" onClick={openPortal}>
                  Continue on GST portal
                </button>
              </div>
            </div>

            <div className="gstr1-tabs" role="tablist" aria-label="Outward supply sections">
              <button type="button" role="tab" aria-selected={activeSection === 'b2b'} onClick={() => setActiveSection('b2b')}>
                B2B <span>{report.b2bInvoiceCount}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeSection === 'b2cLarge'} onClick={() => setActiveSection('b2cLarge')}>
                B2C Large <span>{report.b2cLargeInvoiceCount}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeSection === 'b2cOthers'} onClick={() => setActiveSection('b2cOthers')}>
                B2C Others <span>{report.b2cOthersInvoiceCount}</span>
              </button>
              <button type="button" role="tab" aria-selected={activeSection === 'unclassified'} onClick={() => setActiveSection('unclassified')}>
                Unclassified <span>{report.unclassifiedInvoiceCount}</span>
              </button>
            </div>
            <p className="gstr1-review-note">{report.b2cLargeThresholdNote} B2C Others combines intra-state supplies and inter-state supplies at or below the threshold by place of supply and tax rate.</p>

            <div className="gstr1-table-scroll">
              <table className="gstr1-table">
                <thead>
                  {activeSection === 'b2cOthers' ? (
                    <tr><th>Place of supply</th><th>Supplier GSTIN</th><th>Supply type</th><th>Rate</th><th>Invoices</th><th>Taxable value</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total tax</th></tr>
                  ) : (
                    <tr>
                      <th>Invoice</th>
                      <th>Date</th>
                      <th>{activeSection === 'b2b' ? 'Recipient GSTIN' : activeSection === 'unclassified' ? 'Buyer / GSTIN' : 'Recipient'}</th>
                      <th>Place of supply</th>
                      <th>Taxable value</th>
                      <th>Tax</th>
                      <th>Invoice value</th>
                      {activeSection === 'unclassified' && <th>Classification issue</th>}
                    </tr>
                  )}
                </thead>
                <tbody>
                  {activeSection === 'b2cOthers'
                    ? activeRows.map((row) => (
                      <tr key={`${row.placeOfSupply}-${row.rate}`}>
                        <td data-label="Place of supply">{row.placeOfSupply}</td>
                        <td data-label="Supplier GSTIN">{row.supplierGstin}</td>
                        <td data-label="Supply type">{row.supplyType}</td>
                        <td data-label="Rate">{Number(row.rate || 0)}%</td>
                        <td data-label="Invoices">{row.invoiceCount}</td>
                        <td data-label="Taxable value">{formatCurrency(row.taxableValue)}</td>
                        <td data-label="CGST">{formatCurrency(row.cgst)}</td>
                        <td data-label="SGST">{formatCurrency(row.sgst)}</td>
                        <td data-label="IGST">{formatCurrency(row.igst)}</td>
                        <td data-label="Total tax">{formatCurrency(row.totalTax)}</td>
                      </tr>
                    ))
                    : activeRows.map((invoice) => (
                      <tr key={invoice.invoiceNo}>
                        <td data-label="Invoice">{invoice.invoiceNo || '—'}</td>
                        <td data-label="Date">{formatDate(invoice.date)}</td>
                        <td data-label={activeSection === 'b2b' ? 'Recipient GSTIN' : 'Buyer / recipient'}>
                          {activeSection === 'b2b'
                            ? invoice.buyerGstin
                            : `${invoice.buyerName || 'Unregistered buyer'}${invoice.buyerGstin ? ` (${invoice.buyerGstin})` : ''}`}
                        </td>
                        <td data-label="Place of supply">{invoice.placeOfSupply || '—'}</td>
                        <td data-label="Taxable value">{formatCurrency(invoice.taxableValue)}</td>
                        <td data-label="Tax">{formatCurrency(invoice.taxAmount)}</td>
                        <td data-label="Invoice value">{formatCurrency(invoice.invoiceValue)}</td>
                        {activeSection === 'unclassified' && (
                          <td data-label="Classification issue">{invoice.classificationIssue}</td>
                        )}
                      </tr>
                    ))}
                  {!activeRows.length && (
                    <tr>
                      <td className="gstr1-empty" colSpan={activeSection === 'b2cOthers' ? 10 : activeSection === 'unclassified' ? 8 : 7}>
                        No {activeSection === 'b2cOthers' ? 'B2C Others summary rows' : `${activeSection} invoices`} in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="gstr1-data-panel">
            <div className="gstr1-section-heading">
              <div>
                <h2>HSN/SAC summary</h2>
                <p>Grouped from invoice item snapshots by supply type, HSN, unit, and tax rate where applicable.</p>
              </div>
            </div>
            {report.hsnSummarySplitBySupplyType ? (
              <>
                <Gstr1HsnTable title="HSN summary - B2B" rows={report.hsnB2bSummary || []} />
                <Gstr1HsnTable title="HSN summary - B2C" rows={report.hsnB2cSummary || []} />
              </>
            ) : (
              <Gstr1HsnTable title="HSN summary" rows={report.hsnSummary || []} />
            )}
          </section>
        </>
      )}
    </main>
  );
};

export default Gstr1PreparationWorkspace;
