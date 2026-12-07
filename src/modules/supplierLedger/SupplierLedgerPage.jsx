import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  downloadSupplierLedgerCsv,
  fetchSupplierLedgerPage,
} from './supplierLedgerService';
import '../../Dashboard/LedgerReportPage.css';
import './SupplierLedgerPage.css';

const PAGE_SIZE = 25;
const EMPTY_SUMMARY = {
  billed: 0,
  paid: 0,
  returns: 0,
  opening: 0,
  balance: 0,
  outstandingPayable: 0,
  supplierCredit: 0,
  supplierCount: 0,
};

const formatMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

const formatDate = (value) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }
  const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  const date = new Date(hasTimezone ? value : `${value}+05:30`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
};

const getErrorMessage = (error, action) => {
  if (error?.status === 400) {
    return `${action} was rejected. Check that the dates are valid, the end date is not before the start date, and the range is no longer than 366 days.`;
  }
  if (error?.status === 403) {
    return 'You do not have permission to access the supplier ledger. Ask a store administrator for access.';
  }
  if (error?.status === 404) {
    return 'The supplier ledger is not available for this store type.';
  }
  if (error?.status === 401) {
    return 'Your session has expired. Sign in again to continue.';
  }
  if (error?.networkError) {
    return `${action} could not reach the server. Check your connection and try again.`;
  }
  if (error?.status === undefined) {
    return `${action} returned data the app could not read. Refresh and try again; contact support if it continues.`;
  }
  return `${action} failed (HTTP ${error.status}). Please try again or contact support.`;
};

const SupplierLedgerPage = ({ onBackToDashboard }) => {
  const navigate = useNavigate();
  const backToDashboard = () => {
    if (onBackToDashboard) onBackToDashboard();
    else navigate('/dashboard');
  };
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [supplierOptions, setSupplierOptions] = useState([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const filtersPending = search.trim() !== debouncedSearch;
  const dateRangeError = useMemo(() => {
    if (!startDate || !endDate) return '';
    const from = Date.parse(`${startDate}T00:00:00Z`);
    const to = Date.parse(`${endDate}T00:00:00Z`);
    if (Number.isNaN(from) || Number.isNaN(to)) return 'Enter valid start and end dates.';
    if (to < from) return 'The end date must be on or after the start date.';
    if ((to - from) / 86400000 > 366) return 'Choose a date range of no more than 366 days.';
    return '';
  }, [endDate, startDate]);
  const hasFilters = Boolean(search.trim() || selectedSupplier || startDate || endDate);
  const firstVisibleRecord = totalRecords > 0 ? currentPage * PAGE_SIZE + 1 : 0;
  const lastVisibleRecord = Math.min((currentPage + 1) * PAGE_SIZE, totalRecords);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  useEffect(() => {
    if (filtersPending || dateRangeError) return undefined;

    let active = true;
    const controller = new AbortController();
    const loadPage = async () => {
      setLoading(true);
      setError('');
      try {
        const result = await fetchSupplierLedgerPage({
          page: currentPage,
          size: PAGE_SIZE,
          search: debouncedSearch,
          supplierKey: selectedSupplier,
          from: startDate,
          to: endDate,
        }, controller.signal);
        if (!active) return;

        const lastPage = Math.max(result.page.totalPages - 1, 0);
        if (currentPage > lastPage) {
          setCurrentPage(lastPage);
          return;
        }

        setRows(result.rows);
        setTotalRecords(result.page.totalElements);
        setTotalPages(Math.max(result.page.totalPages, 1));
        setSummary(result.summary);
        if (Array.isArray(result.supplierOptions)) {
          setSupplierOptions(result.supplierOptions);
        }
      } catch (loadError) {
        if (!active || loadError.name === 'AbortError') return;
        setRows([]);
        setTotalRecords(0);
        setTotalPages(1);
        setSummary(EMPTY_SUMMARY);
        setError(getErrorMessage(loadError, 'Supplier ledger'));
      } finally {
        if (active) setLoading(false);
      }
    };

    loadPage();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    currentPage,
    dateRangeError,
    debouncedSearch,
    endDate,
    filtersPending,
    refreshKey,
    selectedSupplier,
    startDate,
  ]);

  const refreshLedger = () => setRefreshKey((key) => key + 1);

  const exportLedger = async () => {
    if (dateRangeError) return;
    setIsExporting(true);
    setError('');
    try {
      await downloadSupplierLedgerCsv({
        search: debouncedSearch,
        supplierKey: selectedSupplier,
        from: startDate,
        to: endDate,
      });
    } catch (exportError) {
      setError(getErrorMessage(exportError, 'Supplier ledger export'));
    } finally {
      setIsExporting(false);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setSelectedSupplier('');
    setStartDate('');
    setEndDate('');
    setCurrentPage(0);
  };

  return (
    <div className="ledger-page supplier-ledger-page">
      <header className="ledger-header">
        <div className="ledger-header-main">
          <button type="button" className="ledger-button secondary" onClick={backToDashboard}>
            ← Back to dashboard
          </button>
          <div className="ledger-header-copy">
            <p className="ledger-eyebrow">Shared retail and pharmacy view</p>
            <h1>Supplier ledger</h1>
            <p>Review supplier bills, payments, returns, and balances for this store.</p>
          </div>
        </div>
        <div className="ledger-header-actions">
          <button type="button" className="ledger-button secondary" onClick={refreshLedger} disabled={loading || Boolean(dateRangeError)}>
            Refresh
          </button>
          <button
            type="button"
            className="ledger-button primary"
            onClick={exportLedger}
            disabled={loading || filtersPending || Boolean(dateRangeError) || isExporting}
          >
            {isExporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </header>

      {error && <div className="ledger-message" role="alert">{error}</div>}
      {dateRangeError && <div className="ledger-message" role="alert">{dateRangeError}</div>}
      {loading && !filtersPending && !dateRangeError && <div className="ledger-message" role="status">Loading supplier ledger…</div>}

      <section className="ledger-summary supplier-ledger-summary" aria-label="Supplier ledger summary">
        <article className="ledger-summary-card"><span>Filtered billed</span><strong>{formatMoney(summary.billed)}</strong><small>Matched entries</small></article>
        <article className="ledger-summary-card"><span>Filtered paid</span><strong>{formatMoney(summary.paid)}</strong><small>Matched entries</small></article>
        <article className="ledger-summary-card"><span>Filtered returns</span><strong>{formatMoney(summary.returns)}</strong><small>Matched entries</small></article>
        <article className="ledger-summary-card"><span>Opening totals</span><strong>{formatMoney(summary.opening)}</strong><small>Matched entries</small></article>
        <article className="ledger-summary-card"><span>Current balance</span><strong>{formatMoney(summary.balance)}</strong><small>{summary.supplierCount} suppliers with ledger balances</small></article>
        <article className="ledger-summary-card"><span>Outstanding payable</span><strong>{formatMoney(summary.outstandingPayable)}</strong><small>Current supplier balances</small></article>
        <article className="ledger-summary-card"><span>Supplier credit</span><strong>{formatMoney(summary.supplierCredit)}</strong><small>Current supplier balances</small></article>
      </section>

      <section className="ledger-panel">
        <div className="ledger-toolbar supplier-ledger-toolbar">
          <label>
            <span>Search suppliers and entries</span>
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setCurrentPage(0);
              }}
              placeholder="Supplier, description, type or source"
            />
          </label>
          <label>
            <span>Supplier{supplierOptions.length ? ` (${supplierOptions.length} available)` : ''}</span>
            <select
              value={selectedSupplier}
              onChange={(event) => {
                setSelectedSupplier(event.target.value);
                setCurrentPage(0);
              }}
            >
              <option value="">All suppliers</option>
              {supplierOptions.map((supplier) => (
                <option key={supplier.key} value={supplier.key}>
                  {supplier.name} ({supplier.moduleType === 'RETAIL' ? 'Retail' : 'Pharmacy'})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>From</span>
            <input type="date" value={startDate} onChange={(event) => {
              setStartDate(event.target.value);
              setCurrentPage(0);
            }} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={endDate} onChange={(event) => {
              setEndDate(event.target.value);
              setCurrentPage(0);
            }} />
          </label>
          <div className="supplier-ledger-filter-actions">
            <button type="button" className="ledger-button text" onClick={clearFilters} disabled={!hasFilters}>
              Clear filters
            </button>
          </div>
        </div>
        <p className="supplier-ledger-window-note">
          {hasFilters ? 'Balances show current totals for suppliers matching these filters.' : 'Showing the most recent 30 days by default. Current balances are all-time.'}
        </p>

        <div className="ledger-table-wrap">
          <table className="ledger-table supplier-ledger-table">
            <thead>
              <tr>
                <th>Date</th><th>Supplier</th><th>Module</th><th>Entry</th><th>Source</th><th>Description</th>
                <th className="numeric">Change</th><th className="numeric">Opening</th><th className="numeric">Closing</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.moduleType}-${row.id}`}>
                  <td>{formatDate(row.date)}</td>
                  <td><strong>{row.supplierName}</strong></td>
                  <td><span className={`supplier-module-badge ${row.moduleType.toLowerCase()}`}>{row.moduleType === 'RETAIL' ? 'Retail' : 'Pharmacy'}</span></td>
                  <td>{row.entryType}</td>
                  <td>{row.sourceType || row.sourceId
                    ? <span className="supplier-ledger-source">{row.sourceType || 'Reference'}{row.sourceId ? ` · ${row.sourceId}` : ''}</span>
                    : '—'}</td>
                  <td className="supplier-ledger-description">{row.description || '—'}</td>
                  <td className={`numeric ${row.balanceDelta > 0 ? 'supplier-ledger-increase' : row.balanceDelta < 0 ? 'supplier-ledger-decrease' : ''}`}>
                    {row.balanceDelta > 0 ? '+' : ''}{formatMoney(row.balanceDelta)}
                  </td>
                  <td className="numeric">{formatMoney(row.openingBalance)}</td>
                  <td className="numeric">{formatMoney(row.closingBalance)}</td>
                </tr>
              ))}
              {!loading && totalRecords === 0 && (
                <tr>
                  <td className="ledger-empty" colSpan="9">
                    {error
                      ? 'Supplier ledger data is unavailable.'
                      : selectedSupplier
                        ? 'This supplier has no ledger entries matching the selected filters. Check the date range or record an opening balance or transaction.'
                        : 'No entries match these filters. Newly created suppliers appear in the Supplier filter; ledger entries appear after a balance or transaction is recorded.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="ledger-table-scroll-hint">Swipe horizontally to view all ledger columns.</p>
        <nav className="ledger-pagination" aria-label="Supplier ledger pagination">
          <span className="ledger-page-range">Showing {firstVisibleRecord}–{lastVisibleRecord} of {totalRecords} entries</span>
          <div className="ledger-page-controls">
            <button
              type="button"
              className="ledger-button secondary"
              onClick={() => setCurrentPage(Math.max(currentPage - 1, 0))}
              disabled={loading || currentPage === 0 || Boolean(dateRangeError)}
              aria-label="Previous supplier ledger page"
            >
              Previous
            </button>
            <span aria-live="polite">Page {currentPage + 1} of {totalPages}</span>
            <button
              type="button"
              className="ledger-button secondary"
              onClick={() => setCurrentPage(Math.min(currentPage + 1, totalPages - 1))}
              disabled={loading || currentPage >= totalPages - 1 || Boolean(dateRangeError)}
              aria-label="Next supplier ledger page"
            >
              Next
            </button>
          </div>
        </nav>
      </section>
      <p className="ledger-footnote">
        Positive changes increase the amount payable. Pharmacy history is based on recorded invoices, payments, and returns; purchase orders without an invoice do not create a payable entry.
      </p>
    </div>
  );
};

export default SupplierLedgerPage;
