import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useNavigate } from 'react-router-dom';
import './InventoryPage.css';
import { API_ENDPOINTS, apiFetch } from '../Config/api';
import logger from '../utils/logger';
import InventoryUploadDialog from '../modules/inventoryUpload/InventoryUploadDialog';
import { canAccessRetailInventoryHistory, canWriteInventory, getCurrentUserRole } from '../Security/storeRoles';
import { formatQuantityWithUnit, getApiErrorMessage, getProductUnitConfiguration } from '../utils/pharmacyUnits.js';

const MedicalInventoryPage = React.lazy(() => import('../modules/medicalInventory/MedicalInventoryPage'));

const exportInventoryData = (items, format = 'csv') => {
  const exportText = (value) => {
    const text = String(value ?? '');
    return format === 'csv' && /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  };
  const rows = items.map((item) => ({
    Item: exportText(item.name || item.product || ''),
    SKU: exportText(item.sku || item.code || ''),
    'HSN/SAC': exportText(item.hsnSac || item.hsn || item.hsnCode || item.sku || item.code || ''),
    'MRP/ Item': Number(item.mrp ?? item.mrpAmount ?? item.price ?? 0),
    QTY: Number(item.quantity ?? item.stock ?? item.qty ?? 0),
    'Inventory Unit': exportText(item.inventoryUnit || item.unit || 'unit'),
    'Purchase Unit': exportText(item.purchaseUnit || item.unit || item.inventoryUnit || 'unit'),
    'Units Per Purchase Unit': Number(item.unitsPerPurchaseUnit || 1),
    Set: exportText(item.set || item.purchaseUnit || item.unit || '1'),
    'Price/QTY': Number(item.price ?? item.sellingPrice ?? item.salePrice ?? item.unitPrice ?? 0),
    'PO Number': exportText(item.poNumber || ''),
    'Min Stock': Number(item.minStock ?? item.minimumStock ?? 0),
    Category: exportText(item.category || item.categoryName || item.group || 'General'),
  }));

  const headers = Object.keys(rows[0] || {});
  const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventory');

  const fileExtension = format === 'excel' ? 'xlsx' : 'csv';
  XLSX.writeFile(workbook, `inventory-export.${fileExtension}`);
};

const MAX_EXPORT_ROWS = 5000;
const EXPORT_PAGE_SIZE = 100;
const EXPORT_COOLDOWN_MS = 60 * 1000;

const normalizeProductPage = (payload) => {
  const data = payload?.data ?? payload;
  const page = data?.page ?? data;
  const rows = Array.isArray(data?.content)
    ? data.content
    : Array.isArray(page?.content)
      ? page.content
      : Array.isArray(data)
        ? data
        : null;
  return { data, page, rows };
};

const normalizeProduct = (product) => ({
  ...product,
  category: product.category ?? product.categoryName ?? product.group ?? product.type ?? 'General',
  hsnSac: product.hsnSac || product.hsn || product.hsnCode || product.sku || '',
  mrp: Number(product.mrp ?? product.mrpAmount ?? product.maximumRetailPrice ?? product.maxRetailPrice ?? product.price ?? 0) || 0,
  price: Number(product.price ?? product.sellingPrice ?? product.salePrice ?? product.unitPrice ?? 0) || 0,
  quantity: Number(product.quantity ?? product.stock ?? product.qty ?? product.ItemQty ?? 0) || 0,
  minStock: Number(product.minStock ?? product.minimumStock ?? 0) || 0,
  ...getProductUnitConfiguration(product),
});

const RetailInventoryPage = ({ retailInventoryEnabled = false }) => {
  const navigate = useNavigate();
  
  const [products, setProducts] = useState([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [inventoryValue, setInventoryValue] = useState(null);
  const [inventoryValueLoading, setInventoryValueLoading] = useState(true);
  const [inventoryValueError, setInventoryValueError] = useState('');
  const [currentPage, setCurrentPage] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [productsError, setProductsError] = useState('');
  const [pageError, setPageError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [productInventoryUnit, setProductInventoryUnit] = useState('unit');
  const [productError, setProductError] = useState('');
  const [exportFormat, setExportFormat] = useState('csv');
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [lastExportAt, setLastExportAt] = useState(0);
  const [role, setRole] = useState(() => getCurrentUserRole());
  const productRequestIdRef = useRef(0);
  const inventoryValueRequestIdRef = useRef(0);
  const inventoryRefreshRef = useRef(null);
  const isInventoryWritable = canWriteInventory(role);
  const canViewStockHistory = retailInventoryEnabled && canAccessRetailInventoryHistory(role);
  
  const PAGE_SIZE = 10;

  const normalizePage = (page, fallback = 0) => {
    const nextPage = Number(page);
    if (!Number.isFinite(nextPage) || nextPage < 0) return fallback;
    return Math.floor(nextPage);
  };
  
  const fetchProducts = async (page = currentPage, search = searchTerm) => {
    const requestedPage = normalizePage(page, 0);
    const requestId = ++productRequestIdRef.current;
    setLoading(true);
    setProductsError('');
    try {
      const params = new URLSearchParams({
        page: requestedPage.toString(),
        size: PAGE_SIZE.toString(),
        search: search || '',
        sortBy: 'id',
        sortDir: 'desc'
      });
      const response = await apiFetch(`${API_ENDPOINTS.products}?${params}`, { omitTenantId: true });
      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({}));
        throw new Error(getApiErrorMessage(
          response.status,
          errorPayload?.message || errorPayload?.error || errorPayload?.data?.message,
          'Products could not be loaded.',
        ));
      }
      const payload = await response.json();
      const { page: pagePayload, rows } = normalizeProductPage(payload);
      if (!Array.isArray(rows)) throw new Error('Product list returned an invalid page.');
      if (requestId !== productRequestIdRef.current) return;
      const pageNumber = normalizePage(pagePayload?.number ?? pagePayload?.pageNumber ?? requestedPage, requestedPage);
      const totalPages = normalizePage(pagePayload?.totalPages ?? 0, 0);
      const safeTotalPages = totalPages > 0 ? totalPages : 0;
      if (safeTotalPages > 0 && pageNumber >= safeTotalPages) {
        return fetchProducts(safeTotalPages - 1, search);
      }
      const normalizedProducts = rows.map(normalizeProduct);

      setProducts(normalizedProducts);
      setTotalProducts(Number(pagePayload?.totalElements ?? normalizedProducts.length) || 0);
      setTotalPages(safeTotalPages);
      setCurrentPage(pageNumber);
    } catch (error) {
      if (requestId !== productRequestIdRef.current) return;
      logger.error('Product fetch failed', error);
      setProducts([]);
      setTotalProducts(0);
      setTotalPages(0);
      setCurrentPage(0);
      setProductsError(error.message || 'Products could not be loaded. Retry to see current stock.');
    } finally {
      if (requestId === productRequestIdRef.current) setLoading(false);
    }
  };

  const fetchInventoryValue = async () => {
    const requestId = ++inventoryValueRequestIdRef.current;
    setInventoryValueLoading(true);
    setInventoryValueError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.inventoryValue, { omitTenantId: true });
      if (!response.ok) {
        throw new Error(`Could not load inventory value (${response.status})`);
      }
      const payload = await response.json();
      const value = Number(payload?.inventoryValue);
      if (!Number.isFinite(value)) {
        throw new Error('Inventory value API returned an invalid amount.');
      }
      if (requestId === inventoryValueRequestIdRef.current) setInventoryValue(value);
    } catch (error) {
      if (requestId !== inventoryValueRequestIdRef.current) return;
      logger.error('Inventory value fetch failed', error);
      setInventoryValue(null);
      setInventoryValueError('Unable to load total inventory value.');
    } finally {
      if (requestId === inventoryValueRequestIdRef.current) setInventoryValueLoading(false);
    }
  };
  
  const handleSearch = (term) => {
    setSearchTerm(term);
    setCurrentPage(0);
    fetchProducts(0, term);
  };
  
  const goToPage = (page) => {
    const nextPage = normalizePage(page, currentPage);
    if (nextPage < 0 || (totalPages > 0 && nextPage >= totalPages)) {
      return;
    }
    setCurrentPage(nextPage);
    fetchProducts(nextPage, searchTerm);
  };
  
const saveProduct = async (e, isEdit = false) => {
  e.preventDefault();
  if (!isInventoryWritable || isSavingRef.current) return;

  const formData = new FormData(e.target);
  const units = getProductUnitConfiguration({
    inventoryUnit: formData.get('inventoryUnit'),
    purchaseUnit: formData.get('purchaseUnit'),
    unitsPerPurchaseUnit: formData.get('unitsPerPurchaseUnit'),
  });
  if (!String(formData.get('inventoryUnit') || '').trim()
    || !String(formData.get('purchaseUnit') || '').trim()
    || !Number.isSafeInteger(Number(formData.get('unitsPerPurchaseUnit')))
    || Number(formData.get('unitsPerPurchaseUnit')) <= 0) {
    setProductError('Choose the stock unit and purchase unit, then enter how many stock units are in one purchase unit. The number must be a positive whole number.');
    return;
  }

  isSavingRef.current = true;
  setIsSaving(true);
  setProductError('');
  const product = {
    name: formData.get('name'),
    category: String(formData.get('category') || '').trim() || 'General',
    hsnSac: formData.get('hsnSac') || formData.get('sku') || '',
    mrp: parseFloat(formData.get('mrp') || 0),
    quantity: parseInt(formData.get('quantity') || 0),
    minStock: parseInt(formData.get('minStock') || 0),
    price: parseFloat(formData.get('price') || 0),
    ...units,
  };

  try {
    const endpoint = isEdit && editingItem?.id
      ? API_ENDPOINTS.productById(editingItem.id)
      : API_ENDPOINTS.products;
    const method = isEdit && editingItem?.id ? 'PUT' : 'POST';

    const response = await apiFetch(endpoint, {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
      omitTenantId: true,
      body: JSON.stringify(product),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      if (isEdit && [400, 409].includes(response.status)) {
        setProductInventoryUnit(editingItem?.inventoryUnit || 'unit');
      }
      setProductError(getApiErrorMessage(
        response.status,
        payload?.message || payload?.error || payload?.data?.message,
        'Product could not be saved.',
      ));
      return;
    }

    setShowAddModal(false);
    setEditingItem(null);
    setProductError('');
    e.target.reset();

    await Promise.all([
      fetchProducts(currentPage, searchTerm),
      fetchInventoryValue(),
    ]);
  } catch (error) {
    logger.error('Product save failed', error);
    setProductError(error.message || 'Product could not be saved.');
  } finally {
    isSavingRef.current = false;
    setIsSaving(false);
  }
};
  
  const deleteItem = async (id) => {
    if (!isInventoryWritable) return;
    if (confirm('Delete product?')) {
      setPageError('');
      try {
        const response = await apiFetch(API_ENDPOINTS.productById(id), {
          method: 'DELETE',
          omitTenantId: true,
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(getApiErrorMessage(
            response.status,
            payload?.message || payload?.error || payload?.data?.message,
            'Product could not be deleted.',
          ));
        }
        await Promise.all([
          fetchProducts(currentPage, searchTerm),
          fetchInventoryValue(),
        ]);
      } catch (error) {
        logger.error('Product delete failed', error);
        setPageError(error.message || 'Product could not be deleted.');
      }
    }
  };
  
  const editItem = (item) => {
    if (!isInventoryWritable) return;
    setEditingItem(item);
    setProductInventoryUnit(item.inventoryUnit || 'unit');
    setProductError('');
    setShowAddModal(true);
  };

  const handleInventoryUploadSuccess = async () => {
    if (!isInventoryWritable) return;
    await fetchProducts(currentPage, searchTerm);
    await fetchInventoryValue();
    setShowUploadModal(false);
  };

  const fetchAllProductsForExport = async (search) => {
    const allProducts = [];
    let page = 0;
    let expectedTotalPages = null;

    while (page <= Math.ceil(MAX_EXPORT_ROWS / EXPORT_PAGE_SIZE)) {
      const params = new URLSearchParams({
        page: String(page),
        size: String(EXPORT_PAGE_SIZE),
        search: search || '',
        sortBy: 'id',
        sortDir: 'desc',
      });
      const response = await apiFetch(`${API_ENDPOINTS.products}?${params}`, { omitTenantId: true });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(getApiErrorMessage(
          response.status,
          payload?.message || payload?.error || payload?.data?.message,
          'Inventory export failed while loading products.',
        ));
      }

      const payload = await response.json();
      const { page: pagePayload, rows } = normalizeProductPage(payload);
      if (!Array.isArray(rows)) throw new Error('Product list returned an invalid page; export was stopped.');

      const totalElements = Number(pagePayload?.totalElements);
      const reportedPages = Number(pagePayload?.totalPages);
      if (Number.isFinite(totalElements) && totalElements > MAX_EXPORT_ROWS) {
        throw new Error(`This export contains more than ${MAX_EXPORT_ROWS} products. Refine the search and try again.`);
      }
      if (Number.isFinite(reportedPages) && reportedPages > 0) {
        expectedTotalPages = reportedPages;
        if (reportedPages * EXPORT_PAGE_SIZE > MAX_EXPORT_ROWS && totalElements === 0) {
          throw new Error(`This export may exceed ${MAX_EXPORT_ROWS} products. Refine the search and try again.`);
        }
      }

      allProducts.push(...rows.map(normalizeProduct));
      if (allProducts.length > MAX_EXPORT_ROWS) {
        throw new Error(`This export exceeds ${MAX_EXPORT_ROWS} products. Refine the search and try again.`);
      }

      if (expectedTotalPages !== null) {
        if (page + 1 >= expectedTotalPages) return allProducts;
      } else if (rows.length < EXPORT_PAGE_SIZE) {
        return allProducts;
      }

      if (rows.length === 0) return allProducts;
      page += 1;
    }

    throw new Error(`This export exceeds ${MAX_EXPORT_ROWS} products. Refine the search and try again.`);
  };

  const handleInventoryExport = async () => {
    const now = Date.now();
    if (now - lastExportAt < EXPORT_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((EXPORT_COOLDOWN_MS - (now - lastExportAt)) / 1000);
      setExportError(`Please wait ${waitSeconds} seconds before exporting again.`);
      return;
    }

    setIsExporting(true);
    setExportError('');
    try {
      const allProducts = await fetchAllProductsForExport(searchTerm);
      if (allProducts.length === 0) {
        setExportError('No products match the current search.');
        return;
      }
      exportInventoryData(allProducts, exportFormat);
      setLastExportAt(Date.now());
    } catch (error) {
      logger.error('Inventory export failed', error);
      setExportError(error.message || 'Inventory export failed. Retry after checking your connection.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleInventoryRefresh = async () => {
    await Promise.all([
      fetchProducts(currentPage, searchTerm),
      fetchInventoryValue(),
    ]);
  };
  inventoryRefreshRef.current = handleInventoryRefresh;

  useEffect(() => {
    setRole(getCurrentUserRole());
    fetchProducts();
    fetchInventoryValue();
  }, []);

  useEffect(() => {
    const refreshInventory = () => inventoryRefreshRef.current?.();
    window.addEventListener('inventory:refresh', refreshInventory);
    return () => window.removeEventListener('inventory:refresh', refreshInventory);
  }, []);

  const lowStockProducts = products.filter(item => Number(item.quantity || 0) <= Number(item.minStock || 0));
  const topCategories = Object.entries(
    products.reduce((acc, item) => {
      const category = item.category || item.group || 'General';
      acc[category] = (acc[category] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]).slice(0, 3);

  return (
    <div className="inventory-page">
      <header className="page-header">
        <button className="back-btn" onClick={() => navigate(-1)}>
          ← Back to Dashboard
        </button>
        <div>
          <h1>📦 Inventory Management</h1>
          <p>{products.length} of {totalProducts} products</p>
          {!isInventoryWritable && <p className="error-text">Read-only mode: inventory viewer access.</p>}
        </div>
      </header>

      <div className="inventory-controls">
        <input 
          type="text" 
          placeholder="🔍 Search name/category/HSN/SAC..." 
          value={searchTerm}
          onChange={(e) => handleSearch(e.target.value)}
          className="search-input"
        />
        <div className="inventory-actions">
          <button
            type="button"
            className={`inventory-refresh-btn ${loading || inventoryValueLoading ? 'is-loading' : ''}`}
            onClick={handleInventoryRefresh}
            disabled={loading || inventoryValueLoading}
            aria-label="Refresh inventory"
            title="Refresh inventory"
          >
            ↻
          </button>
          <div className="export-controls">
            <select
              className="export-select"
              value={exportFormat}
              onChange={(event) => setExportFormat(event.target.value)}
              disabled={isExporting}
              aria-label="Choose export format"
            >
              <option value="csv">CSV</option>
              <option value="excel">Excel</option>
            </select>
            <button className="add-btn secondary export-btn" onClick={handleInventoryExport} disabled={isExporting}>
              {isExporting ? 'Exporting…' : '⬇️ Export all'}
            </button>
          </div>
          <button className="add-btn secondary" onClick={() => setShowUploadModal(true)} disabled={!isInventoryWritable}>
            ⬆️ Upload Inventory
          </button>
          <button className="add-btn secondary" onClick={() => navigate('/inventory/report')}>
            Inventory Report
          </button>
          <button className="add-btn primary" onClick={() => { setEditingItem(null); setProductInventoryUnit('unit'); setProductError(''); setShowAddModal(true); }} disabled={!isInventoryWritable}>
            ➕ Add Product
          </button>
        </div>
      </div>

      {productsError && (
        <div className="inventory-load-error" role="alert">
          <span>{productsError}</span>
          <button type="button" onClick={() => fetchProducts(currentPage, searchTerm)} disabled={loading}>
            {loading ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}
      {pageError && <p className="error-text" role="alert">{pageError}</p>}
      {exportError && <p className="inventory-export-error" role="alert">{exportError}</p>}

      <div className="inventory-insights">
        <div className="insight-card">
          <span className="insight-label">Products in stock</span>
          <strong>{products.filter((item) => Number(item.quantity || 0) > 0).length}</strong>
          <small>Units are shown per product</small>
        </div>
        <div className="insight-card alert-card">
          <span className="insight-label">Low stock</span>
          <strong>{lowStockProducts.length}</strong>
          <small>Products need reorder</small>
        </div>
        <div className="insight-card">
          <span className="insight-label">Inventory value</span>
          <strong>
            {inventoryValueLoading
              ? 'Loading…'
              : inventoryValue === null
                ? 'Unavailable'
                : `₹${inventoryValue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </strong>
          <small>All products at current selling price</small>
          {inventoryValueError && <small className="inventory-value-error" role="alert">{inventoryValueError}</small>}
        </div>
        <div className="insight-card">
          <span className="insight-label">Top category</span>
          <strong>{topCategories[0]?.[0] || 'General'}</strong>
          <small>{topCategories[0]?.[1] || 0} products</small>
        </div>
      </div>

      <div className="inventory-reminder-row">
        <div className="reminder-card">
          <h3>Retailer action queue</h3>
          <ul>
            {lowStockProducts.length > 0 ? lowStockProducts.slice(0, 4).map(item => (
              <li key={item.id}><span>{item.name}</span><strong>{formatQuantityWithUnit(item.quantity, item.inventoryUnit)} left</strong></li>
            )) : <li><span>All good</span><strong>Stock healthy</strong></li>}
          </ul>
        </div>

        <div className="reminder-card">
          <h3>Category snapshot</h3>
          <ul>
            {topCategories.length > 0 ? topCategories.map(([category, count]) => (
              <li key={category}><span>{category}</span><strong>{count} products</strong></li>
            )) : <li><span>No data</span><strong>0 products</strong></li>}
          </ul>
        </div>
      </div>

      {loading && <div className="loading">Loading products...</div>}

      <div className="table-container">
        <table className="inventory-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Product</th>
              <th>Category</th>
              <th>HSN/SAC</th>
              <th>MRP / sale unit</th>
              <th>Quantity</th>
              <th>Minimum stock</th>
              <th>Price / sale unit</th>
              <th>Created</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {products.map((item) => (
              <tr key={item.id} className={item.quantity < item.minStock ? 'low-stock' : ''}>
                <td>#{item.id}</td>
                <td>{item.name}</td>
                <td>{item.category || 'General'}</td>
                <td>{item.hsnSac || item.hsn || item.sku || '-'}</td>
                <td>₹{Number(item.mrp || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                <td className={item.quantity < item.minStock ? 'alert' : ''}>
                  {formatQuantityWithUnit(item.quantity, item.inventoryUnit)} {item.quantity < item.minStock && '⚠️'}
                  {canViewStockHistory && (
                    <button
                      type="button"
                      className="inventory-history-link"
                      onClick={() => navigate(`/retail/inventory/history?productId=${encodeURIComponent(item.id)}`)}
                    >
                      Stock history
                    </button>
                  )}
                </td>
                <td>{formatQuantityWithUnit(item.minStock || 0, item.inventoryUnit)}</td>
                <td>₹{item.price?.toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '-'}</td>
                <td>
                  <button className="action-btn edit" onClick={() => editItem(item)} disabled={!isInventoryWritable}>✏️</button>
                  <button className="action-btn delete" onClick={() => deleteItem(item.id)} disabled={!isInventoryWritable}>🗑️</button>
                </td>
              </tr>
            ))}
            {!loading && !productsError && products.length === 0 && (
              <tr><td className="inventory-empty-row" colSpan="10">No products match this inventory view.</td></tr>
            )}
            {loading && products.length === 0 && (
              <tr><td className="inventory-empty-row" colSpan="10">Loading products…</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="table-scroll-hint">Swipe horizontally to view all inventory columns.</p>

      <div className="pagination">
        <button onClick={() => goToPage(currentPage - 1)} disabled={currentPage <= 0 || totalPages === 0}>
          ← Previous
        </button>
        <span>Page {Math.max(currentPage + 1, totalPages > 0 ? 1 : 0)} of {totalPages || 1}</span>
        <button onClick={() => goToPage(currentPage + 1)} disabled={totalPages === 0 || currentPage + 1 >= totalPages}>
          Next →
        </button>
      </div>

      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h3>{editingItem ? 'Edit Product' : 'Add New Product'}</h3>
            <form onSubmit={(e) => saveProduct(e, !!editingItem)}>
              <input name="name" defaultValue={editingItem?.name || ''} placeholder="Product Name *" required />
              <input name="category" defaultValue={editingItem?.category || ''} placeholder="Category" />
              <input name="hsnSac" defaultValue={editingItem?.hsnSac || editingItem?.hsn || editingItem?.sku || ''} placeholder="HSN/SAC" />
              <label>Stock &amp; sale unit<input name="inventoryUnit" value={productInventoryUnit} onChange={(event) => setProductInventoryUnit(event.target.value)} maxLength="32" placeholder="e.g., piece" required /></label>
              <label>Unit bought from supplier<input name="purchaseUnit" defaultValue={editingItem?.purchaseUnit || editingItem?.unit || 'unit'} maxLength="32" placeholder="e.g., box" required /></label>
              <label>Stock units per purchase unit<input name="unitsPerPurchaseUnit" type="number" min="1" step="1" defaultValue={editingItem?.unitsPerPurchaseUnit ?? 1} placeholder="e.g., 12" required /></label>
              <p className="unit-conversion-help" role="note">
                <strong>Example:</strong> You buy 1 box of 12 pieces. Set the stock unit to <strong>piece</strong>,
                the purchase unit to <strong>box</strong>, and enter <strong>12</strong>. If you buy pieces individually,
                use <strong>piece</strong> for both units and enter <strong>1</strong>. Stock and prices use the stock unit.
              </p>
              <label>MRP per stock unit (₹)<input name="mrp" type="number" step="0.01" defaultValue={editingItem?.mrp || ''} min="0" /></label>
              <label>Current stock ({editingItem?.inventoryUnit || editingItem?.unit || productInventoryUnit})<input name="quantity" type="number" defaultValue={editingItem?.quantity || 0} required min="0" step="1" /></label>
              <label>Low-stock alert level ({editingItem?.inventoryUnit || editingItem?.unit || productInventoryUnit})<input name="minStock" type="number" defaultValue={editingItem?.minStock || ''} min="0" step="1" /></label>
              <label>Your sale price per stock unit (₹)<input name="price" type="number" step="0.01" defaultValue={editingItem?.price || ''} required min="0" /></label>
              {productError && <p className="error-text" role="alert">{productError}</p>}
              <div className="modal-actions">
                <button type="button" className="btn cancel" onClick={() => setShowAddModal(false)}>Cancel</button>
                <button type="submit" className="btn primary" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <InventoryUploadDialog
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        onUploadSuccess={handleInventoryUploadSuccess}
      />
    </div>
  );
};

const InventoryPage = ({ pharmacyInventoryEnabled = false, medicalUnitsEnabled = false, retailInventoryEnabled = false }) => (
  pharmacyInventoryEnabled
    ? <React.Suspense fallback={<div className="loading-screen" role="status">Loading pharmacy inventory…</div>}><MedicalInventoryPage medicalUnitsEnabled={medicalUnitsEnabled} /></React.Suspense>
    : <RetailInventoryPage retailInventoryEnabled={retailInventoryEnabled} />
);

export default InventoryPage;
