import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useNavigate } from 'react-router-dom';
import './InventoryPage.css';
import { API_ENDPOINTS, apiFetch } from '../Config/api';
import logger from '../utils/logger';
import InventoryUploadDialog from '../modules/inventoryUpload/InventoryUploadDialog';
import { canWriteInventory, getCurrentUserRole } from '../Security/storeRoles';

const MedicalInventoryPage = React.lazy(() => import('../modules/medicalInventory/MedicalInventoryPage'));

const exportInventoryData = (items, format = 'csv') => {
  const rows = items.map((item) => ({
    Id: item.id,
    Product: item.name,
    Category: item.category || 'General',
    HSN_SAC: item.hsnSac || item.hsn || item.sku || '-',
    MRP: Number(item.mrp || 0),
    Quantity: Number(item.quantity || 0),
    Min_Stock: Number(item.minStock || 0),
    Selling_Price: Number(item.price || 0),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventory');

  const fileExtension = format === 'excel' ? 'xlsx' : 'csv';
  XLSX.writeFile(workbook, `inventory-export.${fileExtension}`);
};

const MAX_EXPORT_ROWS = 500;
const EXPORT_COOLDOWN_MS = 60 * 1000;

const RetailInventoryPage = () => {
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
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [exportFormat, setExportFormat] = useState('csv');
  const [lastExportAt, setLastExportAt] = useState(0);
  const [role, setRole] = useState(() => getCurrentUserRole());
  const isInventoryWritable = canWriteInventory(role);
  
  const PAGE_SIZE = 10;

  const normalizePage = (page, fallback = 0) => {
    const nextPage = Number(page);
    if (!Number.isFinite(nextPage) || nextPage < 0) return fallback;
    return Math.floor(nextPage);
  };
  
  const fetchProducts = async (page = currentPage, search = searchTerm) => {
    const requestedPage = normalizePage(page, 0);
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: requestedPage.toString(),
        size: PAGE_SIZE.toString(),
        search: search || '',
        sortBy: 'id',
        sortDir: 'desc'
      });
      const response = await apiFetch(`${API_ENDPOINTS.products}?${params}`);
      if (!response.ok) {
        throw new Error(`Could not load products (${response.status})`);
      }
      const data = await response.json();
      const pagePayload = data && typeof data === 'object' && 'page' in data ? data.page : data;
      const pageNumber = normalizePage(pagePayload?.number ?? requestedPage, requestedPage);
      const totalPages = normalizePage(pagePayload?.totalPages ?? 0, 0);
      const safeTotalPages = totalPages > 0 ? totalPages : 0;
      const normalizedProducts = (Array.isArray(data.content) ? data.content : []).map((product) => ({
        ...product,
        category: product.category ?? product.categoryName ?? product.group ?? product.type ?? 'General',
        hsnSac: product.hsnSac || product.hsn || product.hsnCode || product.sku || '',
        mrp: Number(product.mrp ?? product.mrpAmount ?? product.maximumRetailPrice ?? product.maxRetailPrice ?? product.price ?? 0) || 0,
        price: Number(product.price ?? product.sellingPrice ?? product.salePrice ?? product.unitPrice ?? 0) || 0,
        quantity: Number(product.quantity ?? product.stock ?? product.qty ?? product.ItemQty ?? 0) || 0,
        minStock: Number(product.minStock ?? product.minimumStock ?? 0) || 0,
      }));

      setProducts(normalizedProducts);
      setTotalProducts(Number(pagePayload?.totalElements ?? normalizedProducts.length) || 0);
      setTotalPages(safeTotalPages);
      setCurrentPage(Math.min(pageNumber, safeTotalPages > 0 ? safeTotalPages - 1 : 0));
    } catch (error) {
      logger.error('Product fetch failed', error);
      setProducts([]);
      setTotalProducts(0);
      setTotalPages(0);
      setCurrentPage(0);
    } finally {
      setLoading(false);
    }
  };

  const fetchInventoryValue = async () => {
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
    } catch (error) {
      logger.error('Inventory value fetch failed', error);
      setInventoryValue(null);
      setInventoryValueError('Unable to load total inventory value.');
    } finally {
      setInventoryValueLoading(false);
    }
  };
  
  useEffect(() => {
    setRole(getCurrentUserRole());
    fetchProducts();
    fetchInventoryValue();
  }, []);
  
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

  isSavingRef.current = true;
  setIsSaving(true);
  const formData = new FormData(e.target);

  const product = {
    name: formData.get('name'),
    category: String(formData.get('category') || '').trim() || 'General',
    hsnSac: formData.get('hsnSac') || formData.get('sku') || '',
    mrp: parseFloat(formData.get('mrp') || 0),
    quantity: parseInt(formData.get('quantity') || 0),
    minStock: parseInt(formData.get('minStock') || 0),
    price: parseFloat(formData.get('price') || 0),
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
      body: JSON.stringify(product),
    });

    if (!response.ok) {
      logger.warn('Product save rejected', { status: response.status });
      alert(`Save failed: ${response.status}`);
      return;
    }

    setShowAddModal(false);
    setEditingItem(null);
    e.target.reset();

    await Promise.all([
      fetchProducts(currentPage, searchTerm),
      fetchInventoryValue(),
    ]);
  } catch (error) {
    logger.error('Product save failed', error);
    alert('Save failed');
  } finally {
    isSavingRef.current = false;
    setIsSaving(false);
  }
};
  
  const deleteItem = async (id) => {
    if (!isInventoryWritable) return;
    if (confirm('Delete product?')) {
      const response = await apiFetch(API_ENDPOINTS.productById(id), {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(`Delete failed (${response.status})`);
      await Promise.all([
        fetchProducts(currentPage, searchTerm),
        fetchInventoryValue(),
      ]);
    }
  };
  
  const editItem = (item) => {
    if (!isInventoryWritable) return;
    setEditingItem(item);
    setShowAddModal(true);
  };

  const handleInventoryUploadSuccess = async () => {
    if (!isInventoryWritable) return;
    await fetchProducts(currentPage, searchTerm);
    await fetchInventoryValue();
    setShowUploadModal(false);
  };

  const handleInventoryExport = () => {
    const now = Date.now();
    if (now - lastExportAt < EXPORT_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((EXPORT_COOLDOWN_MS - (now - lastExportAt)) / 1000);
      alert(`Please wait ${waitSeconds}s before exporting again.`);
      return;
    }

    if (products.length > MAX_EXPORT_ROWS) {
      alert(`Export is limited to ${MAX_EXPORT_ROWS} rows. Please refine your search first.`);
      return;
    }

    exportInventoryData(products, exportFormat);
    setLastExportAt(now);
  };

  const handleInventoryRefresh = async () => {
    await Promise.all([
      fetchProducts(currentPage, searchTerm),
      fetchInventoryValue(),
    ]);
  };

  const lowStockProducts = products.filter(item => Number(item.quantity || 0) <= Number(item.minStock || 0));
  const totalUnits = products.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const topCategories = Object.entries(
    products.reduce((acc, item) => {
      const category = item.category || item.group || 'General';
      acc[category] = (acc[category] || 0) + Number(item.quantity || 0);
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
              aria-label="Choose export format"
            >
              <option value="csv">CSV</option>
              <option value="excel">Excel</option>
            </select>
            <button className="add-btn secondary export-btn" onClick={handleInventoryExport}>
              ⬇️ Export
            </button>
          </div>
          <button className="add-btn secondary" onClick={() => setShowUploadModal(true)} disabled={!isInventoryWritable}>
            ⬆️ Upload Inventory
          </button>
          <button className="add-btn secondary" onClick={() => navigate('/inventory/report')}>
            Inventory Report
          </button>
          <button className="add-btn primary" onClick={() => setShowAddModal(true)} disabled={!isInventoryWritable}>
            ➕ Add Product
          </button>
        </div>
      </div>

      <div className="inventory-insights">
        <div className="insight-card">
          <span className="insight-label">Total stock</span>
          <strong>{totalUnits}</strong>
          <small>Units available</small>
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
          <small>{topCategories[0]?.[1] || 0} units</small>
        </div>
      </div>

      <div className="inventory-reminder-row">
        <div className="reminder-card">
          <h3>Retailer action queue</h3>
          <ul>
            {lowStockProducts.length > 0 ? lowStockProducts.slice(0, 4).map(item => (
              <li key={item.id}><span>{item.name}</span><strong>{item.quantity} left</strong></li>
            )) : <li><span>All good</span><strong>Stock healthy</strong></li>}
          </ul>
        </div>

        <div className="reminder-card">
          <h3>Category snapshot</h3>
          <ul>
            {topCategories.length > 0 ? topCategories.map(([category, count]) => (
              <li key={category}><span>{category}</span><strong>{count} pcs</strong></li>
            )) : <li><span>No data</span><strong>0 pcs</strong></li>}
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
              <th>MRP</th>
              <th>Qty</th>
              <th>Min Stock</th>
              <th>Price</th>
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
                  {item.quantity} {item.quantity < item.minStock && '⚠️'}
                </td>
                <td>{item.minStock || 0}</td>
                <td>₹{item.price?.toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '-'}</td>
                <td>
                  <button className="action-btn edit" onClick={() => editItem(item)} disabled={!isInventoryWritable}>✏️</button>
                  <button className="action-btn delete" onClick={() => deleteItem(item.id)} disabled={!isInventoryWritable}>🗑️</button>
                </td>
              </tr>
            ))}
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
              <input name="mrp" type="number" step="0.01" defaultValue={editingItem?.mrp || ''} placeholder="MRP ₹" min="0" />
              <input name="quantity" type="number" defaultValue={editingItem?.quantity || 0} placeholder="Quantity *" required min="0" />
              <input name="minStock" type="number" defaultValue={editingItem?.minStock || ''} placeholder="Min Stock" min="0" />
              <input name="price" type="number" step="0.01" defaultValue={editingItem?.price || ''} placeholder="Price ₹ *" required min="0" />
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

const InventoryPage = ({ pharmacyInventoryEnabled = false }) => (
  pharmacyInventoryEnabled
    ? <React.Suspense fallback={<div className="loading-screen" role="status">Loading pharmacy inventory…</div>}><MedicalInventoryPage /></React.Suspense>
    : <RetailInventoryPage />
);

export default InventoryPage;
