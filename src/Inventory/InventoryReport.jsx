import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../Config/api';
import './InventoryPage.css';

const PAGE_SIZE = 25;
const STOCK_FILTERS = {
  all: 'All stock',
  in_stock: 'In stock',
  low_stock: 'Low stock',
  out_of_stock: 'Out of stock',
};
const normalizeText = (value, fallback = '') => String(value ?? '').trim() || fallback;

const formatMoney = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(Number(value) || 0);

const InventoryReport = ({ onBackToDashboard, embedded = false }) => {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [pageInfo, setPageInfo] = useState({
    number: 0,
    totalElements: 0,
    totalPages: 0,
  });
  const [inventoryValue, setInventoryValue] = useState(null);
  const [inventoryValueLoading, setInventoryValueLoading] = useState(true);
  const [inventoryValueError, setInventoryValueError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [hsnFilter, setHsnFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [allProducts, setAllProducts] = useState([]);
  const [filteredProducts, setFilteredProducts] = useState([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadInventoryValue = async () => {
    setInventoryValueLoading(true);
    setInventoryValueError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.inventoryValue);
      if (!response.ok) {
        throw new Error(`Could not load inventory value (${response.status})`);
      }
      const payload = await response.json();
      const value = Number(payload?.inventoryValue);
      if (!Number.isFinite(value)) {
        throw new Error('Inventory value API returned an invalid amount.');
      }
      setInventoryValue(value);
    } catch (loadError) {
      setInventoryValue(null);
      setInventoryValueError(loadError.message || 'Unable to load total inventory value.');
    } finally {
      setInventoryValueLoading(false);
    }
  };

  const loadProducts = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.productsWithSize(1000));
      if (!response.ok) {
        throw new Error(`Could not load inventory report (${response.status})`);
      }
      const payload = await response.json();
      const sourceRows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.content)
          ? payload.content
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
      if (!Array.isArray(sourceRows)) {
        throw new Error('Inventory report API returned an unsupported response format.');
      }
      setAllProducts(sourceRows.map((product) => ({
        ...product,
        quantity: Number(product.quantity) || 0,
        minStock: Number(product.minStock) || 0,
        price: Number(product.price) || 0,
      })));
    } catch (loadError) {
      setAllProducts([]);
      setProducts([]);
      setPageInfo({ number: 0, totalElements: 0, totalPages: 0 });
      setError(loadError.message || 'Unable to load inventory report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
    loadInventoryValue();
  }, []);

  useEffect(() => {
    const query = appliedSearch.toLowerCase();
    const next = allProducts.filter((product) => {
      const category = normalizeText(product.category || product.categoryName || product.group || product.type, 'General');
      const hsn = normalizeText(product.hsn || product.hsnSac || product.hsnCode, '-');
      const quantity = Number(product.quantity) || 0;
      const minimum = Number(product.minStock) || 0;
      const matchesSearch = !query
        || normalizeText(product.name).toLowerCase().includes(query)
        || normalizeText(product.sku).toLowerCase().includes(query)
        || category.toLowerCase().includes(query)
        || hsn.toLowerCase().includes(query);
      const matchesCategory = categoryFilter === 'all' || category === categoryFilter;
      const matchesHsn = hsnFilter === 'all' || hsn === hsnFilter;
      const matchesStock = stockFilter === 'all'
        || (stockFilter === 'out_of_stock' && quantity === 0)
        || (stockFilter === 'low_stock' && quantity > 0 && quantity <= minimum)
        || (stockFilter === 'in_stock' && quantity > minimum);
      return matchesSearch && matchesCategory && matchesHsn && matchesStock;
    });

    setFilteredProducts(next);
    setCurrentPage(0);
  }, [allProducts, appliedSearch, categoryFilter, hsnFilter, stockFilter]);

  useEffect(() => {
    const totalPages = Math.ceil(filteredProducts.length / PAGE_SIZE);
    const safePage = totalPages === 0 ? 0 : Math.min(currentPage, totalPages - 1);
    const start = safePage * PAGE_SIZE;
    setProducts(filteredProducts.slice(start, start + PAGE_SIZE));
    setPageInfo({
      number: safePage,
      totalElements: filteredProducts.length,
      totalPages,
    });
  }, [currentPage, filteredProducts]);

  const handleSearch = (event) => {
    event.preventDefault();
    setAppliedSearch(searchTerm.trim());
    setCurrentPage(0);
  };

  const refreshReport = () => {
    loadProducts();
    loadInventoryValue();
  };

  const pageValue = products.reduce(
    (total, product) => total + (product.quantity * product.price),
    0
  );
  const firstResult = pageInfo.totalElements === 0 ? 0 : (pageInfo.number * PAGE_SIZE) + 1;
  const lastResult = Math.min((pageInfo.number + 1) * PAGE_SIZE, pageInfo.totalElements);
  const categories = [...new Set(allProducts.map((product) =>
    normalizeText(product.category || product.categoryName || product.group || product.type, 'General')
  ))].sort((a, b) => a.localeCompare(b));
  const hsnValues = [...new Set(allProducts.map((product) =>
    normalizeText(product.hsn || product.hsnSac || product.hsnCode, '-')
  ))].sort((a, b) => a.localeCompare(b));
  const inStockCount = allProducts.filter((product) =>
    Number(product.quantity) > Number(product.minStock)
  ).length;
  const lowStockCount = allProducts.filter((product) => {
    const quantity = Number(product.quantity) || 0;
    const minimum = Number(product.minStock) || 0;
    return quantity > 0 && quantity <= minimum;
  }).length;
  const outOfStockCount = allProducts.filter((product) => Number(product.quantity) === 0).length;

  return (
    <main className={`inventory-page inventory-report-page${embedded ? ' ledger-embedded' : ''}`}>
      <header className="page-header">
        <button type="button" className="back-btn" onClick={() => {
          if (onBackToDashboard) onBackToDashboard();
          else navigate('/dashboard');
        }}>
          ← Back to Dashboard
        </button>
        <div>
          <h1>Inventory Ledger</h1>
          <p>Product stock, category, HSN/SAC, and availability status</p>
        </div>
      </header>

      {error && <div className="inventory-report-error" role="alert">{error}</div>}

      <section className="inventory-insights inventory-report-insights" aria-label="Inventory totals">
        <div className="insight-card">
          <span className="insight-label">Total inventory value</span>
          <strong>
            {inventoryValueLoading
              ? 'Loading…'
              : inventoryValue === null
                ? 'Unavailable'
                : formatMoney(inventoryValue)}
          </strong>
          <small>All products, at current selling price</small>
          {inventoryValueError && (
            <small className="inventory-value-error" role="alert">{inventoryValueError}</small>
          )}
        </div>
        <div className="insight-card">
          <span className="insight-label">Products in report</span>
          <strong>{filteredProducts.length.toLocaleString('en-IN')}</strong>
          <small>{appliedSearch || categoryFilter !== 'all' || hsnFilter !== 'all' || stockFilter !== 'all'
            ? 'Matching the active filters'
            : 'Across this retailer inventory'}</small>
        </div>
        <div className="insight-card stock-in">
          <span className="insight-label">In stock</span>
          <strong>{inStockCount.toLocaleString('en-IN')}</strong>
          <small>Above minimum stock</small>
        </div>
        <div className="insight-card stock-low">
          <span className="insight-label">Low stock</span>
          <strong>{lowStockCount.toLocaleString('en-IN')}</strong>
          <small>At or below minimum stock</small>
        </div>
        <div className="insight-card stock-out">
          <span className="insight-label">Out of stock</span>
          <strong>{outOfStockCount.toLocaleString('en-IN')}</strong>
          <small>Available quantity is zero</small>
        </div>
      </section>

      <div className="inventory-controls inventory-report-controls">
        <form className="inventory-report-search" onSubmit={handleSearch}>
          <input
            type="search"
            className="search-input"
            maxLength={100}
            placeholder="Search product, SKU, category or HSN/SAC..."
            aria-label="Search inventory report"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <button type="submit" className="add-btn primary" disabled={loading}>Search</button>
        </form>
        <div className="inventory-ledger-filters">
          <label>
            <span>Category</span>
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="all">All categories</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label>
            <span>HSN/SAC</span>
            <select value={hsnFilter} onChange={(event) => setHsnFilter(event.target.value)}>
              <option value="all">All HSN/SAC</option>
              {hsnValues.map((hsn) => <option key={hsn} value={hsn}>{hsn}</option>)}
            </select>
          </label>
          <label>
            <span>Stock status</span>
            <select value={stockFilter} onChange={(event) => setStockFilter(event.target.value)}>
              {Object.entries(STOCK_FILTERS).map(([value, label]) =>
                <option key={value} value={value}>{label}</option>
              )}
            </select>
          </label>
          <button type="button" className="add-btn secondary" onClick={() => {
            setSearchTerm('');
            setAppliedSearch('');
            setCategoryFilter('all');
            setHsnFilter('all');
            setStockFilter('all');
            setCurrentPage(0);
          }}>Clear filters</button>
        </div>
        <button type="button" className="add-btn secondary" onClick={refreshReport} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="table-container">
        <table className="inventory-table inventory-report-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>SKU</th>
              <th>Category</th>
              <th>HSN/SAC</th>
              <th>Quantity</th>
              <th>Min stock</th>
              <th>Status</th>
              <th>Unit price</th>
              <th>Stock value</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="9" className="inventory-report-placeholder">Loading inventory ledger...</td></tr>
            ) : products.length === 0 ? (
              <tr><td colSpan="9" className="inventory-report-placeholder">No inventory records match these filters.</td></tr>
            ) : products.map((product) => {
              const quantity = Number(product.quantity) || 0;
              const minimum = Number(product.minStock) || 0;
              const status = quantity === 0
                ? { key: 'out', label: 'Out of stock' }
                : quantity <= minimum
                  ? { key: 'low', label: 'Low stock' }
                  : { key: 'in', label: 'In stock' };
              return (
                <tr key={product.id}>
                  <td data-label="Product"><strong>{normalizeText(product.name, 'Unnamed product')}</strong></td>
                  <td data-label="SKU">{normalizeText(product.sku, '-')}</td>
                  <td data-label="Category">{normalizeText(product.category || product.categoryName || product.group || product.type, 'General')}</td>
                  <td data-label="HSN/SAC">{normalizeText(product.hsn || product.hsnSac || product.hsnCode, '-')}</td>
                  <td data-label="Quantity">{quantity.toLocaleString('en-IN')}</td>
                  <td data-label="Min stock">{minimum.toLocaleString('en-IN')}</td>
                  <td data-label="Status"><span className={`inventory-stock-status ${status.key}`}>{status.label}</span></td>
                  <td data-label="Unit price">{formatMoney(product.price)}</td>
                  <td data-label="Stock value">{formatMoney(quantity * product.price)}</td>
                </tr>
              );
            })}
          </tbody>
          {!loading && products.length > 0 && (
            <tfoot>
              <tr>
                <th colSpan="8">This page stock value</th>
                <th>{formatMoney(pageValue)}</th>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {pageInfo.totalPages > 0 && (
        <nav className="pagination inventory-report-pagination" aria-label="Inventory report pagination">
          <span>Showing {firstResult}–{lastResult} of {pageInfo.totalElements}</span>
          <button
            type="button"
            onClick={() => setCurrentPage((page) => Math.max(page - 1, 0))}
            disabled={loading || pageInfo.number === 0}
            aria-label="Previous inventory report page"
          >
            ← Previous
          </button>
          <span aria-current="page">{pageInfo.number + 1} of {pageInfo.totalPages}</span>
          <button
            type="button"
            onClick={() => setCurrentPage((page) => Math.min(page + 1, pageInfo.totalPages - 1))}
            disabled={loading || pageInfo.number + 1 >= pageInfo.totalPages}
            aria-label="Next inventory report page"
          >
            Next →
          </button>
        </nav>
      )}
    </main>
  );
};

export default InventoryReport;
