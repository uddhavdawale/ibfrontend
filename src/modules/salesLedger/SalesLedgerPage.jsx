import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchProductPerformance, fetchSalesLedgerPage } from './salesLedgerService';
import '../../Dashboard/LedgerReportPage.css';

const PAGE_SIZE = 25;
const EMPTY_SUMMARY = { salesTotal: 0, paidTotal: 0, dueTotal: 0, invoiceCount: 0, cancelledCount: 0 };

const formatMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(Number(value) || 0);

const formatDate = (value) => {
  if (!value) return '-';
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (!parts) return String(value);
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const SalesLedgerPage = ({ onBackToDashboard }) => {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [page, setPage] = useState({ number: 0, size: PAGE_SIZE, totalElements: 0, totalPages: 0 });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [billType, setBillType] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [currentPage, setCurrentPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [productPerformance, setProductPerformance] = useState([]);
  const [productPerformanceLoading, setProductPerformanceLoading] = useState(false);
  const [productPerformanceError, setProductPerformanceError] = useState('');
  const [productPerformanceLoaded, setProductPerformanceLoaded] = useState(false);
  const [activeView, setActiveView] = useState('sales');
  const [productView, setProductView] = useState('top');
  const [productSearch, setProductSearch] = useState('');

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  useEffect(() => {
    if (search.trim() !== debouncedSearch) return undefined;
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    fetchSalesLedgerPage({ page: currentPage, size: PAGE_SIZE, search: debouncedSearch, billType, paymentStatus, from, to }, controller.signal)
      .then((result) => {
        if (!active) return;
        if (currentPage >= result.page.totalPages && result.page.totalPages > 0) {
          setCurrentPage(result.page.totalPages - 1);
          return;
        }
        setRows(result.rows);
        setSummary(result.summary);
        setPage(result.page);
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setRows([]);
        setSummary(EMPTY_SUMMARY);
        setPage({ number: currentPage, size: PAGE_SIZE, totalElements: 0, totalPages: 0 });
        if (loadError.status === 400) setError(loadError.message || 'Invalid filter values. Check the date range and filters.');
        else if (loadError.status === 403) setError('You do not have permission to view the sales ledger.');
        else setError(loadError instanceof Error ? loadError.message : 'Unable to load sales ledger.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; controller.abort(); };
  }, [billType, currentPage, debouncedSearch, from, paymentStatus, refreshKey, search, to]);

  useEffect(() => {
    if (activeView !== 'insights' || productPerformanceLoaded) return undefined;
    let active = true;
    const controller = new AbortController();
    setProductPerformanceLoading(true);
    setProductPerformanceError('');
    fetchProductPerformance(controller.signal)
      .then((items) => {
        if (active) {
          setProductPerformance(items);
          setProductPerformanceLoaded(true);
        }
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setProductPerformance([]);
        setProductPerformanceError(loadError.message || 'Unable to load product performance.');
      })
      .finally(() => {
        if (active) setProductPerformanceLoading(false);
      });
    return () => { active = false; controller.abort(); };
  }, [activeView, productPerformanceLoaded, refreshKey]);

  const backToDashboard = () => onBackToDashboard ? onBackToDashboard() : navigate('/dashboard');
  const resetPage = () => setCurrentPage(0);
  const firstRecord = page.totalElements > 0 ? page.number * page.size + 1 : 0;
  const lastRecord = page.totalElements > 0 ? Math.min((page.number + 1) * page.size, page.totalElements) : 0;
  const normalizedProductSearch = productSearch.trim().toLowerCase();
  const searchedProducts = productPerformance.filter((product) =>
    !normalizedProductSearch
    || product.name.toLowerCase().includes(normalizedProductSearch)
    || String(product.sku).toLowerCase().includes(normalizedProductSearch)
    || product.category.toLowerCase().includes(normalizedProductSearch)
  );
  const topProducts = [...searchedProducts]
    .sort((a, b) => b.sold - a.sold || b.revenue - a.revenue)
    .filter((product) => product.sold > 0)
    .slice(0, 10);
  const lowSalesProducts = [...searchedProducts]
    .sort((a, b) => a.sold - b.sold || a.revenue - b.revenue)
    .slice(0, 10);
  const visibleProducts = productView === 'top' ? topProducts : lowSalesProducts;

  return (
    <div className="ledger-page">
      <header className="ledger-header">
        <div className="ledger-header-main">
          <button type="button" className="ledger-button secondary" onClick={backToDashboard}>← Back to dashboard</button>
          <div className="ledger-header-copy"><p className="ledger-eyebrow">Sales report</p><h1>Sales ledger</h1><p>Review GST and non-GST invoice balances for this store.</p></div>
        </div>
        <button type="button" className="ledger-button secondary" onClick={() => {
          setProductPerformanceLoaded(false);
          setRefreshKey((value) => value + 1);
        }} disabled={loading || productPerformanceLoading}>Refresh</button>
      </header>

      <nav className="sales-ledger-tabs" role="tablist" aria-label="Sales ledger views">
        <button
          type="button"
          role="tab"
          id="sales-ledger-tab"
          aria-selected={activeView === 'sales'}
          aria-controls="sales-ledger-panel"
          className={activeView === 'sales' ? 'active' : ''}
          onClick={() => setActiveView('sales')}
        >
          Sales Ledger
        </button>
        <button
          type="button"
          role="tab"
          id="product-insights-tab"
          aria-selected={activeView === 'insights'}
          aria-controls="product-insights-panel"
          className={activeView === 'insights' ? 'active' : ''}
          onClick={() => {
            setActiveView('insights');
            setProductPerformanceLoaded(false);
            setProductPerformanceLoading(true);
            setProductPerformanceError('');
          }}
        >
          Product Insights
        </button>
      </nav>

      {error && activeView === 'sales' && <div className="ledger-message" role="alert">{error}</div>}
      {activeView === 'sales' && (
        <div id="sales-ledger-panel" role="tabpanel" aria-labelledby="sales-ledger-tab">
          {loading && <div className="ledger-message" role="status">Loading sales ledger…</div>}
          <section className="ledger-summary" aria-label="Ledger summary">
            <article className="ledger-summary-card"><span>Total sales</span><strong>{formatMoney(summary.salesTotal)}</strong><small>{summary.invoiceCount} invoices</small></article>
            <article className="ledger-summary-card"><span>Paid</span><strong>{formatMoney(summary.paidTotal)}</strong><small>Matching filtered invoices</small></article>
            <article className="ledger-summary-card due"><span>Due</span><strong>{formatMoney(summary.dueTotal)}</strong><small>{summary.cancelledCount} cancelled</small></article>
          </section>
        </div>
      )}

      {activeView === 'insights' && <section id="product-insights-panel" role="tabpanel" aria-labelledby="product-insights-tab" className="sales-product-performance">
        <div className="sales-product-performance-header">
          <div>
            <p className="ledger-eyebrow">Product insights</p>
            <h2 id="product-performance-heading">Product performance</h2>
          </div>
          <input
            type="search"
            value={productSearch}
            onChange={(event) => setProductSearch(event.target.value)}
            placeholder="Search product, SKU or category"
            aria-label="Search product performance"
          />
        </div>
        <div className="sales-product-performance-tabs" role="tablist" aria-label="Product performance view">
          <button type="button" role="tab" aria-selected={productView === 'top'} className={productView === 'top' ? 'active' : ''} onClick={() => setProductView('top')}>Top sellers</button>
          <button type="button" role="tab" aria-selected={productView === 'low'} className={productView === 'low' ? 'active' : ''} onClick={() => setProductView('low')}>Lowest sellers</button>
        </div>
        {productPerformanceError && <div className="ledger-message" role="alert">{productPerformanceError}</div>}
        {productPerformanceLoading ? (
          <div className="ledger-message" role="status">Loading product performance…</div>
        ) : (
          <div className="sales-product-performance-grid">
            {visibleProducts.map((product, index) => (
              <article className="sales-product-card" key={product.id}>
                <div className="sales-product-rank">#{index + 1}</div>
                <div className="sales-product-copy">
                  <strong>{product.name}</strong>
                  <span>{product.sku !== '-' ? `SKU ${product.sku}` : product.category}</span>
                </div>
                <dl>
                  <div><dt>Units sold</dt><dd>{product.sold.toLocaleString('en-IN')}</dd></div>
                  <div><dt>Revenue</dt><dd>{formatMoney(product.revenue)}</dd></div>
                  <div><dt>Profit</dt><dd>{product.profit === null ? 'Cost unavailable' : formatMoney(product.profit)}</dd></div>
                </dl>
              </article>
            ))}
            {visibleProducts.length === 0 && (
              <div className="sales-product-empty">
                {productView === 'top' ? 'No products have sales in the available data.' : 'No product performance records match the search.'}
              </div>
            )}
          </div>
        )}
      </section>}

      {activeView === 'sales' && <section className="ledger-panel">
        <div className="ledger-toolbar">
          <label><span>Search</span><input value={search} onChange={(event) => { setSearch(event.target.value); resetPage(); }} placeholder="Invoice, customer or phone" /></label>
          <label><span>Bill type</span><select value={billType} onChange={(event) => { setBillType(event.target.value); resetPage(); }}><option value="">All types</option><option value="GST">GST</option><option value="NON_GST">Non-GST</option></select></label>
          <label><span>Payment status</span><select value={paymentStatus} onChange={(event) => { setPaymentStatus(event.target.value); resetPage(); }}><option value="">All statuses</option><option value="PENDING">Pending</option><option value="PARTIAL">Partial</option><option value="PAID">Paid</option><option value="CANCELLED">Cancelled</option></select></label>
          <label><span>From</span><input type="date" value={from} onChange={(event) => { setFrom(event.target.value); resetPage(); }} /></label>
          <label><span>To</span><input type="date" value={to} onChange={(event) => { setTo(event.target.value); resetPage(); }} /></label>
          <button type="button" className="ledger-button text" onClick={() => { setSearch(''); setDebouncedSearch(''); setBillType(''); setPaymentStatus(''); setFrom(''); setTo(''); resetPage(); }}>Clear filters</button>
        </div>
        <div className="ledger-table-wrap">
          <table className="ledger-table">
            <thead><tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Type</th><th>Payment method</th><th>Payment status</th><th>Invoice status</th><th className="numeric">Total</th><th className="numeric">Paid</th><th className="numeric">Due</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.billType}-${row.id}`}>
                  <td data-label="Date">{formatDate(row.date)}</td>
                  <td data-label="Invoice"><strong>{row.invoiceNo}</strong></td>
                  <td data-label="Customer">{row.customerName || '-'}{row.customerPhone && <small>{row.customerPhone}</small>}</td>
                  <td data-label="Type"><span className={`ledger-type ${row.billType === 'GST' ? 'gst' : 'non-gst'}`}>{row.billType}</span></td>
                  <td data-label="Payment method">{row.paymentMethod || '-'}</td>
                  <td data-label="Payment status"><span className={`ledger-status ${String(row.paymentStatus).toLowerCase()}`}>{row.paymentStatus}</span></td>
                  <td data-label="Invoice status">{row.invoiceStatus || '-'}</td>
                  <td data-label="Total" className="numeric">{formatMoney(row.total)}</td>
                  <td data-label="Paid" className="numeric">{formatMoney(row.paid)}</td>
                  <td data-label="Due" className={`numeric ${Number(row.due) > 0 ? 'amount-due' : ''}`}>{formatMoney(row.due)}</td>
                </tr>
              ))}
              {!loading && rows.length === 0 && <tr><td className="ledger-empty" colSpan="10">{error ? 'Sales data is unavailable.' : 'No invoices match these filters.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <nav className="ledger-pagination" aria-label="Sales ledger pagination">
          <span>Showing {firstRecord}–{lastRecord} of {page.totalElements} records</span>
          <div className="ledger-page-controls">
            <button type="button" className="ledger-button secondary" onClick={() => setCurrentPage((value) => Math.max(value - 1, 0))} disabled={loading || page.number === 0}>Previous</button>
            <span aria-live="polite">Page {page.totalPages === 0 ? 0 : page.number + 1} of {page.totalPages}</span>
            <button type="button" className="ledger-button secondary" onClick={() => setCurrentPage((value) => Math.min(value + 1, page.totalPages - 1))} disabled={loading || page.totalPages === 0 || page.number >= page.totalPages - 1}>Next</button>
          </div>
        </nav>
      </section>}
    </div>
  );
};

export default SalesLedgerPage;
