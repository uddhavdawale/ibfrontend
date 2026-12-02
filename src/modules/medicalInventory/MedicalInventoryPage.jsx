import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { canWriteInventory, getCurrentUserRole } from '../../Security/storeRoles';
import logger from '../../utils/logger';
import createSecureIdempotencyKey from '../../utils/createSecureIdempotencyKey';
import './MedicalInventoryPage.css';

const PAGE_SIZE = 50;
const MOVEMENT_PAGE_SIZE = 50;

const readResponse = async (response, action) => {
  const rawBody = await response.text();
  let payload = {};
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = { message: rawBody };
    }
  }
  if (!response.ok) {
    const error = new Error(payload?.message || payload?.error || `${action} failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return payload;
};

const getRows = (payload) => {
  const candidates = [
    payload?.content,
    payload?.page?.content,
    payload?.data?.content,
    payload?.data?.page?.content,
    payload?.items,
    payload?.data?.items,
    payload?.data,
    payload,
  ];
  return candidates.find(Array.isArray) || [];
};

const getPageInfo = (payload, pageSize) => {
  const page = payload?.page ?? payload?.data?.page ?? payload?.data ?? payload;
  const number = Number(page?.number ?? page?.page ?? page?.pageNumber ?? 0);
  const reportedTotalPages = Number(page?.totalPages ?? 0);
  const totalElements = Number(page?.totalElements ?? 0);
  return {
    number: Number.isFinite(number) && number >= 0 ? number : 0,
    totalPages: reportedTotalPages > 0
      ? reportedTotalPages
      : totalElements > 0 ? Math.ceil(totalElements / pageSize) : 0,
  };
};

const getDataObject = (payload) => payload?.data ?? payload;

const formatCount = (value) => {
  const count = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isFinite(count)
    ? count.toLocaleString('en-IN')
    : '—';
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
};

const formatTimestamp = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const getBatchName = (batch) => (
  batch.productName || batch.product?.name || batch.name || `Product ${batch.productId || ''}`.trim()
);

const getBatchStatus = (batch) => {
  if (batch.legacyBatch === true) return { label: 'Legacy · verify before sale', tone: 'legacy' };
  if (batch.saleable !== true) {
    const expiry = batch.expiryDate ? new Date(`${String(batch.expiryDate).slice(0, 10)}T00:00:00`) : null;
    if (expiry && !Number.isNaN(expiry.getTime()) && expiry < new Date(new Date().setHours(0, 0, 0, 0))) {
      return { label: 'Expired · not saleable', tone: 'danger' };
    }
    return { label: 'Held · not saleable', tone: 'held' };
  }
  if (Number(batch.availableQuantity) <= 0) return { label: 'Depleted', tone: 'neutral' };
  if (!batch.expiryDate) return { label: 'Expiry unavailable', tone: 'held' };
  const expiry = new Date(`${String(batch.expiryDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(expiry.getTime())) return { label: 'Check expiry', tone: 'held' };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysUntilExpiry = Math.ceil((expiry.getTime() - today.getTime()) / 86400000);
  if (daysUntilExpiry < 0) return { label: 'Expired · not saleable', tone: 'danger' };
  if (daysUntilExpiry <= 90) return { label: `Expiring in ${daysUntilExpiry}d`, tone: 'warning' };
  return { label: 'Saleable', tone: 'success' };
};

const MedicalInventoryPage = () => {
  const navigate = useNavigate();
  const canWrite = canWriteInventory(getCurrentUserRole());
  const [alerts, setAlerts] = useState(null);
  const [alertsError, setAlertsError] = useState('');
  const [batches, setBatches] = useState([]);
  const [batchPage, setBatchPage] = useState(0);
  const [batchTotalPages, setBatchTotalPages] = useState(0);
  const [batchFilters, setBatchFilters] = useState({
    productId: '',
    expiryBefore: '',
    includeEmpty: false,
  });
  const [batchFilterDraft, setBatchFilterDraft] = useState({
    productId: '',
    expiryBefore: '',
    includeEmpty: false,
  });
  const [batchLoading, setBatchLoading] = useState(true);
  const [batchError, setBatchError] = useState('');
  const [movements, setMovements] = useState([]);
  const [movementPage, setMovementPage] = useState(0);
  const [movementTotalPages, setMovementTotalPages] = useState(0);
  const [movementFilters, setMovementFilters] = useState({ productId: '', from: '', to: '' });
  const [movementFilterDraft, setMovementFilterDraft] = useState({ productId: '', from: '', to: '' });
  const [movementLoading, setMovementLoading] = useState(false);
  const [movementError, setMovementError] = useState('');
  const [activeView, setActiveView] = useState('batches');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [operation, setOperation] = useState('receipt');
  const [targetBatch, setTargetBatch] = useState(null);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [productError, setProductError] = useState('');
  const batchRequestIdRef = useRef(0);
  const movementRequestIdRef = useRef(0);
  const savingRef = useRef(false);
  const operationIdempotencyRef = useRef(null);

  const loadBatches = useCallback(async (page, filters) => {
    const requestId = ++batchRequestIdRef.current;
    setBatchLoading(true);
    setBatchError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryBatchesPage(page, PAGE_SIZE, filters));
      const payload = await readResponse(response, 'Batch register');
      if (requestId !== batchRequestIdRef.current) return;
      const pageInfo = getPageInfo(payload, PAGE_SIZE);
      setBatches(getRows(payload));
      setBatchPage(pageInfo.number);
      setBatchTotalPages(pageInfo.totalPages);
    } catch (error) {
      if (requestId !== batchRequestIdRef.current) return;
      logger.error('Pharmacy batch register load failed', error);
      setBatchError(error.message || 'Unable to load batches. Retry to see current stock.');
      setBatches([]);
      setBatchTotalPages(0);
    } finally {
      if (requestId === batchRequestIdRef.current) setBatchLoading(false);
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    setAlertsError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryAlerts(90));
      const payload = await readResponse(response, 'Inventory alerts');
      setAlerts(getDataObject(payload));
    } catch (error) {
      logger.error('Pharmacy inventory alerts load failed', error);
      setAlerts(null);
      setAlertsError(error.message || 'Unable to load current inventory alerts.');
    }
  }, []);

  const loadMovements = useCallback(async (page, filters) => {
    const requestId = ++movementRequestIdRef.current;
    setMovementLoading(true);
    setMovementError('');
    try {
      const response = await apiFetch(
        API_ENDPOINTS.pharmacyInventoryMovementsPage(page, MOVEMENT_PAGE_SIZE, filters),
      );
      const payload = await readResponse(response, 'Movement history');
      if (requestId !== movementRequestIdRef.current) return;
      const pageInfo = getPageInfo(payload, MOVEMENT_PAGE_SIZE);
      setMovements(getRows(payload));
      setMovementPage(pageInfo.number);
      setMovementTotalPages(pageInfo.totalPages);
    } catch (error) {
      if (requestId !== movementRequestIdRef.current) return;
      logger.error('Pharmacy inventory movement history load failed', error);
      setMovementError(error.message || 'Unable to load movement history.');
      setMovements([]);
      setMovementTotalPages(0);
    } finally {
      if (requestId === movementRequestIdRef.current) setMovementLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBatches(batchPage, batchFilters);
  }, [batchPage, batchFilters, loadBatches]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  useEffect(() => {
    if (activeView === 'movements') loadMovements(movementPage, movementFilters);
  }, [activeView, movementPage, movementFilters, loadMovements]);

  useEffect(() => {
    if (!modalOpen || operation !== 'receipt') return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setProductError('');
      try {
        const response = await apiFetch(API_ENDPOINTS.productsPage(0, 25, productSearch.trim()));
        const payload = await readResponse(response, 'Product search');
        if (active) setProducts(getRows(payload));
      } catch (error) {
        logger.error('Pharmacy receipt product search failed', error);
        if (active) {
          setProducts([]);
          setProductError(error.message || 'Unable to search the product catalog.');
        }
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [modalOpen, operation, productSearch]);

  const openOperation = (nextOperation, batch = null) => {
    setOperation(nextOperation);
    setTargetBatch(batch);
    setProductSearch('');
    setProducts([]);
    setProductError('');
    setNotice('');
    setModalOpen(true);
    operationIdempotencyRef.current = null;
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setTargetBatch(null);
  };

  const refreshInventory = () => {
    loadBatches(batchPage, batchFilters);
    loadAlerts();
    if (activeView === 'movements') loadMovements(movementPage, movementFilters);
  };

  const submitStockOperation = async (event) => {
    event.preventDefault();
    if (!canWrite || savingRef.current) return;
    const formData = new FormData(event.currentTarget);
    const quantity = Number(formData.get('quantity'));
    const productId = String(formData.get('productId') || '').trim();
    const batchNumber = String(formData.get('batchNumber') || '').trim();
    const expiryDate = String(formData.get('expiryDate') || '').trim();
    const purchasePriceValue = String(formData.get('purchasePrice') || '').trim();
    const supplierReference = String(formData.get('supplierReference') || '').trim();
    const reason = String(formData.get('reason') || '').trim();
    let payload;

    if (operation === 'receipt') {
      if (!productId || !batchNumber || batchNumber.length > 80 || !expiryDate
        || !Number.isSafeInteger(quantity) || quantity <= 0) {
        setNotice('Select a product and enter a valid batch number, expiry date, and positive whole-number quantity.');
        return;
      }
      if (purchasePriceValue && (!Number.isFinite(Number(purchasePriceValue)) || Number(purchasePriceValue) < 0)) {
        setNotice('Purchase price must be zero or a positive amount.');
        return;
      }
      payload = { productId, batchNumber, expiryDate, quantity };
      if (purchasePriceValue) payload.purchasePrice = Number(purchasePriceValue);
      if (supplierReference) payload.supplierReference = supplierReference;
    } else if (operation === 'verify') {
      if (!targetBatch?.id || !batchNumber || batchNumber.length > 80 || !expiryDate
        || !Number.isSafeInteger(quantity) || quantity <= 0) {
        setNotice('Confirm the physical batch number, expiry date, and positive whole-number quantity.');
        return;
      }
      payload = { batchNumber, expiryDate, quantity };
    } else if (operation === 'writeoff') {
      const availableQuantity = Number(targetBatch?.availableQuantity);
      if (!targetBatch?.id || !Number.isSafeInteger(quantity) || quantity <= 0
        || !reason || reason.length > 250
        || (Number.isFinite(availableQuantity) && quantity > availableQuantity)) {
        setNotice('Enter a valid write-off quantity within the batch balance and a reason of 250 characters or fewer.');
        return;
      }
      const confirmed = window.confirm(
        `Write off ${quantity} unit${quantity === 1 ? '' : 's'} from ${getBatchName(targetBatch)} · ${targetBatch.batchNumber || 'batch'}? This cannot be undone.`,
      );
      if (!confirmed) return;
      payload = { quantity, reason };
    } else {
      const name = String(formData.get('name') || '').trim();
      const category = String(formData.get('category') || '').trim() || 'Medicine';
      const hsnSac = String(formData.get('hsnSac') || '').trim();
      const price = Number(formData.get('price'));
      const mrp = Number(formData.get('mrp'));
      if (!name || name.length > 150 || !Number.isFinite(price) || price <= 0
        || !Number.isFinite(mrp) || mrp <= 0) {
        setNotice('Enter a medicine name and valid selling price and MRP.');
        return;
      }
      payload = { name, category, hsnSac, price, mrp, quantity: 0, minStock: 0 };
    }

    let idempotencyKey;
    const requestFingerprint = JSON.stringify({ operation, batchId: targetBatch?.id ?? null, payload });
    if (operation === 'receipt' || operation === 'verify') {
      try {
        const previousAttempt = operationIdempotencyRef.current;
        idempotencyKey = previousAttempt?.fingerprint === requestFingerprint
          ? previousAttempt.key
          : createSecureIdempotencyKey();
      } catch (error) {
        setNotice(error.message || 'Secure stock submission is unavailable in this browser.');
        return;
      }
      operationIdempotencyRef.current = { fingerprint: requestFingerprint, key: idempotencyKey };
    }

    savingRef.current = true;
    setSaving(true);
    setNotice('');
    try {
      const endpoint = operation === 'receipt'
        ? API_ENDPOINTS.pharmacyInventoryReceipts
        : operation === 'verify'
          ? API_ENDPOINTS.pharmacyInventoryBatchVerify(targetBatch.id)
          : operation === 'writeoff'
            ? API_ENDPOINTS.pharmacyInventoryBatchWriteOff(targetBatch.id)
            : API_ENDPOINTS.products;
      const headers = { 'Content-Type': 'application/json' };
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
      const response = await apiFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      await readResponse(response, operation === 'receipt'
        ? 'Stock receipt'
        : operation === 'verify'
          ? 'Legacy batch verification'
          : operation === 'writeoff' ? 'Batch write-off' : 'Medicine product creation');
      operationIdempotencyRef.current = null;
      setModalOpen(false);
      setTargetBatch(null);
      setNotice(operation === 'receipt'
        ? 'Stock receipt recorded. The server will include it in saleable stock only after validation.'
        : operation === 'verify'
          ? 'Legacy batch verification recorded.'
          : operation === 'writeoff'
            ? 'Batch write-off recorded.'
            : 'Medicine added with zero stock. Record a receipt to add a saleable batch.');
      refreshInventory();
    } catch (error) {
      logger.error('Pharmacy inventory operation failed', error);
      if (Number(error.status) >= 400 && Number(error.status) < 500) {
        operationIdempotencyRef.current = null;
      }
      setNotice(error.message || 'Unable to save this inventory operation.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const updateBatchFilter = (key, value) => {
    setBatchFilterDraft((current) => ({ ...current, [key]: value }));
  };

  const updateMovementFilter = (key, value) => {
    setMovementFilterDraft((current) => ({ ...current, [key]: value }));
  };

  const applyMovementFilters = () => {
    if (movementFilterDraft.from && movementFilterDraft.to
      && movementFilterDraft.from > movementFilterDraft.to) {
      setMovementError('The start date must be on or before the end date.');
      return;
    }
    setMovementFilters({ ...movementFilterDraft });
    setMovementPage(0);
  };

  const modalTitle = operation === 'receipt'
    ? 'Receive stock'
    : operation === 'verify'
      ? 'Verify migrated batch'
      : operation === 'writeoff' ? 'Write off stock' : 'Add medicine';

  return (
    <main className="pharmacy-inventory-page">
      <header className="pharmacy-page-header">
        <button type="button" className="pharmacy-back-button" onClick={() => navigate('/dashboard')}>
          ← Dashboard
        </button>
        <div className="pharmacy-title-copy">
          <span className="pharmacy-kicker">MEDICAL &amp; PHARMA WORKSPACE</span>
          <h1>Inventory</h1>
          <p>Manage verified medicine batches, expiry alerts, and a traceable stock ledger.</p>
        </div>
        <div className="pharmacy-header-actions">
          <button type="button" className="pharmacy-button secondary" onClick={refreshInventory}>
            Refresh
          </button>
          <button
            type="button"
            className="pharmacy-button secondary"
            onClick={() => openOperation('product')}
            disabled={!canWrite}
          >
            + Add medicine
          </button>
          <button
            type="button"
            className="pharmacy-button primary"
            onClick={() => openOperation('receipt')}
            disabled={!canWrite}
          >
            + Receive stock
          </button>
        </div>
      </header>

      {!canWrite && (
        <p className="pharmacy-readonly-note">
          Read-only access: you can review batches and movement history, but cannot change stock.
        </p>
      )}
      {notice && <p className="pharmacy-notice" role="status" aria-live="polite">{notice}</p>}

      <section className="pharmacy-alert-section" aria-label="Inventory alerts">
        <div className="pharmacy-section-heading">
          <div>
            <span className="pharmacy-kicker">STORE HEALTH</span>
            <h2>Inventory alerts</h2>
          </div>
          <span className="pharmacy-alert-window">
            Expiry window: {formatCount(alerts?.expiryWindowDays ?? 90)} days
          </span>
        </div>
        {alertsError && (
          <div className="pharmacy-inline-error" role="alert">
            <span>{alertsError}</span>
            <button type="button" onClick={loadAlerts}>Retry alerts</button>
          </div>
        )}
        <div className="pharmacy-alert-grid">
          <article className="pharmacy-alert-card">
            <span>Low-stock products</span>
            <strong>{formatCount(alerts?.lowStockProductCount)}</strong>
            <small>Product-level reorder indicator</small>
          </article>
          <article className="pharmacy-alert-card danger">
            <span>Expired batches</span>
            <strong>{formatCount(alerts?.expiredBatchCount)}</strong>
            <small>Not available for sale</small>
          </article>
          <article className="pharmacy-alert-card warning">
            <span>Expiring batches</span>
            <strong>{formatCount(alerts?.expiringBatchCount)}</strong>
            <small>Within the configured expiry window</small>
          </article>
        </div>
      </section>

      <section className="pharmacy-register-panel">
        <div className="pharmacy-section-heading pharmacy-register-heading">
          <div>
            <span className="pharmacy-kicker">CONTROLLED STOCK</span>
            <h2>{activeView === 'batches' ? 'Batch register' : 'Movement history'}</h2>
          </div>
          {activeView === 'batches' && canWrite && (
            <p className="pharmacy-workflow-hint">Only verified, saleable, unexpired batches can be allocated at checkout.</p>
          )}
        </div>

        <div className="pharmacy-view-tabs" role="tablist" aria-label="Inventory views">
          <button
            id="pharmacy-batches-tab"
            type="button"
            role="tab"
            aria-selected={activeView === 'batches'}
            aria-controls="pharmacy-batches-panel"
            className={activeView === 'batches' ? 'selected' : ''}
            onClick={() => setActiveView('batches')}
          >
            Batches
          </button>
          <button
            id="pharmacy-movements-tab"
            type="button"
            role="tab"
            aria-selected={activeView === 'movements'}
            aria-controls="pharmacy-movements-panel"
            className={activeView === 'movements' ? 'selected' : ''}
            onClick={() => setActiveView('movements')}
          >
            Movement history
          </button>
        </div>

        {activeView === 'batches' ? (
          <div id="pharmacy-batches-panel" role="tabpanel" aria-labelledby="pharmacy-batches-tab">
            <div className="pharmacy-filter-row">
              <label>
                <span>Product ID</span>
                <input
                  type="text"
                  inputMode="text"
                  value={batchFilterDraft.productId}
                  onChange={(event) => updateBatchFilter('productId', event.target.value.trim())}
                  placeholder="Filter by product ID"
                />
              </label>
              <label>
                <span>Expiry before</span>
                <input
                  type="date"
                  value={batchFilterDraft.expiryBefore}
                  onChange={(event) => updateBatchFilter('expiryBefore', event.target.value)}
                />
              </label>
              <label className="pharmacy-checkbox-filter">
                <input
                  type="checkbox"
                  checked={batchFilterDraft.includeEmpty}
                  onChange={(event) => updateBatchFilter('includeEmpty', event.target.checked)}
                />
                <span>Include empty batches</span>
              </label>
              <button
                type="button"
                className="pharmacy-button secondary pharmacy-filter-apply"
                onClick={() => {
                  setBatchFilters({ ...batchFilterDraft });
                  setBatchPage(0);
                }}
              >
                Apply filters
              </button>
            </div>

            {batchError && (
              <div className="pharmacy-inline-error" role="alert">
                <span>{batchError}</span>
                <button type="button" onClick={() => loadBatches(batchPage, batchFilters)}>Retry batches</button>
              </div>
            )}

            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead>
                  <tr>
                    <th>Medicine</th>
                    <th>Batch</th>
                    <th>Expiry</th>
                    <th>Available</th>
                    <th>Sale status</th>
                    <th><span className="pharmacy-sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((batch) => {
                    const status = getBatchStatus(batch);
                    return (
                      <tr key={batch.id}>
                        <td data-label="Medicine">
                          <strong>{getBatchName(batch)}</strong>
                          {batch.legacyBatch === true && <small className="pharmacy-row-note">Migrated stock is held until verified.</small>}
                        </td>
                        <td data-label="Batch">{batch.batchNumber || '—'}</td>
                        <td data-label="Expiry">{formatDate(batch.expiryDate)}</td>
                        <td data-label="Available">{formatCount(batch.availableQuantity)}</td>
                        <td data-label="Sale status">
                          <span className={`pharmacy-status-pill ${status.tone}`}>{status.label}</span>
                        </td>
                        <td data-label="Actions" className="pharmacy-row-actions">
                          {batch.legacyBatch === true && canWrite && (
                            <button type="button" className="pharmacy-text-button" onClick={() => openOperation('verify', batch)}>
                              Verify lot
                            </button>
                          )}
                          {Number(batch.availableQuantity) > 0 && canWrite && (
                            <button type="button" className="pharmacy-text-button danger" onClick={() => openOperation('writeoff', batch)}>
                              Write off
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!batchLoading && !batchError && batches.length === 0 && (
                    <tr><td className="pharmacy-empty-cell" colSpan="6">No batches match these filters.</td></tr>
                  )}
                  {batchLoading && (
                    <tr><td className="pharmacy-empty-cell" colSpan="6">Loading batch register…</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="pharmacy-pagination">
              <span>Page {batchTotalPages ? batchPage + 1 : 0} of {batchTotalPages || 0}</span>
              <div>
                <button type="button" onClick={() => setBatchPage((page) => Math.max(0, page - 1))} disabled={batchLoading || batchPage <= 0}>Previous</button>
                <button
                  type="button"
                  onClick={() => setBatchPage((page) => page + 1)}
                  disabled={batchLoading || !batchTotalPages || batchPage + 1 >= batchTotalPages}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div id="pharmacy-movements-panel" role="tabpanel" aria-labelledby="pharmacy-movements-tab">
            <div className="pharmacy-filter-row movement-filters">
              <label>
                <span>Product ID</span>
                <input
                  type="text"
                  value={movementFilterDraft.productId}
                  onChange={(event) => updateMovementFilter('productId', event.target.value.trim())}
                  placeholder="All products"
                />
              </label>
              <label>
                <span>From</span>
                <input type="date" value={movementFilterDraft.from} onChange={(event) => updateMovementFilter('from', event.target.value)} />
              </label>
              <label>
                <span>To</span>
                <input type="date" value={movementFilterDraft.to} onChange={(event) => updateMovementFilter('to', event.target.value)} />
              </label>
              <button
                type="button"
                className="pharmacy-button secondary pharmacy-filter-apply"
                onClick={applyMovementFilters}
              >
                Apply filters
              </button>
            </div>
            {movementError && (
              <div className="pharmacy-inline-error" role="alert">
                <span>{movementError}</span>
                <button type="button" onClick={() => loadMovements(movementPage, movementFilters)}>Retry history</button>
              </div>
            )}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table pharmacy-movement-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Medicine / batch</th>
                    <th>Movement</th>
                    <th>Quantity</th>
                    <th>Balance after</th>
                    <th>Reason / reference</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((movement) => (
                    <tr key={movement.id}>
                      <td data-label="Date">{formatTimestamp(movement.createdAt || movement.timestamp || movement.movementDate)}</td>
                      <td data-label="Medicine / batch">
                        <strong>{movement.productName || movement.product?.name || 'Medicine'}</strong>
                        <small>{movement.batchNumber || movement.batch?.batchNumber || '—'}</small>
                      </td>
                      <td data-label="Movement">{movement.movementType || movement.type || '—'}</td>
                      <td data-label="Quantity">{formatCount(movement.deltaQuantity ?? movement.quantityDelta ?? movement.quantityChange ?? movement.quantity ?? movement.signedQuantity)}</td>
                      <td data-label="Balance after">{formatCount(movement.afterQuantity ?? movement.quantityAfter ?? movement.balanceAfter)}</td>
                      <td data-label="Reason / reference">
                        <span>{movement.note || movement.reason || '—'}</span>
                        {(movement.referenceType || movement.referenceId) && (
                          <small>
                            {[movement.referenceType, movement.referenceId].filter(Boolean).join(' · ')}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!movementLoading && !movementError && movements.length === 0 && (
                    <tr><td className="pharmacy-empty-cell" colSpan="6">No stock movements match this view.</td></tr>
                  )}
                  {movementLoading && <tr><td className="pharmacy-empty-cell" colSpan="6">Loading movement history…</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="pharmacy-pagination">
              <span>Page {movementTotalPages ? movementPage + 1 : 0} of {movementTotalPages || 0}</span>
              <div>
                <button type="button" onClick={() => setMovementPage((page) => Math.max(0, page - 1))} disabled={movementLoading || movementPage <= 0}>Previous</button>
                <button
                  type="button"
                  onClick={() => setMovementPage((page) => page + 1)}
                  disabled={movementLoading || !movementTotalPages || movementPage + 1 >= movementTotalPages}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {modalOpen && (
        <div
          className="pharmacy-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <section
            className="pharmacy-operation-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pharmacy-operation-title"
          >
            <div className="pharmacy-modal-heading">
              <div>
                <span className="pharmacy-kicker">INVENTORY OPERATION</span>
                <h2 id="pharmacy-operation-title">{modalTitle}</h2>
                {targetBatch && <p>{getBatchName(targetBatch)} · {targetBatch.batchNumber || 'Legacy batch'}</p>}
              </div>
              <button type="button" className="pharmacy-close-button" onClick={closeModal} disabled={saving} aria-label="Close dialog">×</button>
            </div>

            {operation === 'verify' && (
              <p className="pharmacy-modal-guidance">
                Confirm the physical lot details before releasing migrated legacy stock. Expired stock remains non-saleable.
              </p>
            )}
            {operation === 'writeoff' && (
              <p className="pharmacy-modal-guidance">
                A write-off is permanent, requires a reason, and will be recorded in the movement ledger.
              </p>
            )}
            {operation === 'product' && (
              <p className="pharmacy-modal-guidance">
                Products are created with zero quantity. Use a stock receipt to add a tracked batch.
              </p>
            )}

            <form className="pharmacy-operation-form" onSubmit={submitStockOperation}>
              {operation === 'receipt' && (
                <>
                  <label className="pharmacy-form-wide">
                    <span>Search product</span>
                    <input
                      type="search"
                      value={productSearch}
                      onChange={(event) => setProductSearch(event.target.value)}
                      placeholder="Search existing product name or code"
                      autoComplete="off"
                    />
                  </label>
                  {productError && <p className="pharmacy-inline-error pharmacy-form-wide" role="alert">{productError}</p>}
                  <label className="pharmacy-form-wide">
                    <span>Product</span>
                    <select name="productId" required defaultValue="">
                      <option value="" disabled>{products.length ? 'Select product' : 'Search for a product'}</option>
                      {products.map((product) => (
                        <option key={product.id ?? product.productId} value={product.id ?? product.productId}>
                          {product.name || product.productName || 'Product'}{product.sku ? ` · ${product.sku}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Batch number</span>
                    <input name="batchNumber" autoComplete="off" maxLength="80" required />
                  </label>
                  <label>
                    <span>Expiry date</span>
                    <input name="expiryDate" type="date" required />
                  </label>
                  <label>
                    <span>Quantity received</span>
                    <input name="quantity" type="number" min="1" step="1" inputMode="numeric" required />
                  </label>
                  <label>
                    <span>Purchase price per unit (optional)</span>
                    <input name="purchasePrice" type="number" min="0" step="0.01" inputMode="decimal" />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Supplier reference (optional)</span>
                    <input name="supplierReference" maxLength="120" autoComplete="off" />
                  </label>
                </>
              )}

              {operation === 'verify' && (
                <>
                  <label>
                    <span>Verified batch number</span>
                    <input name="batchNumber" defaultValue={targetBatch?.batchNumber || ''} maxLength="80" autoComplete="off" required />
                  </label>
                  <label>
                    <span>Verified expiry date</span>
                    <input name="expiryDate" type="date" defaultValue={targetBatch?.expiryDate || ''} required />
                  </label>
                  <label>
                    <span>Physically verified quantity</span>
                    <input name="quantity" type="number" min="1" step="1" inputMode="numeric" required />
                  </label>
                </>
              )}

              {operation === 'writeoff' && (
                <>
                  <label>
                    <span>Quantity to write off</span>
                    <input
                      name="quantity"
                      type="number"
                      min="1"
                      max={targetBatch?.availableQuantity}
                      step="1"
                      inputMode="numeric"
                      required
                    />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Reason (required)</span>
                    <textarea name="reason" maxLength="250" rows="3" required placeholder="For example: expired, damaged, or recalled stock" />
                  </label>
                </>
              )}

              {operation === 'product' && (
                <>
                  <label className="pharmacy-form-wide">
                    <span>Medicine name</span>
                    <input name="name" maxLength="150" autoComplete="off" required />
                  </label>
                  <label>
                    <span>Category</span>
                    <input name="category" defaultValue="Medicine" maxLength="80" />
                  </label>
                  <label>
                    <span>HSN / SAC or product code</span>
                    <input name="hsnSac" maxLength="80" autoComplete="off" />
                  </label>
                  <label>
                    <span>Selling price (₹)</span>
                    <input name="price" type="number" min="0.01" step="0.01" inputMode="decimal" required />
                  </label>
                  <label>
                    <span>MRP (₹)</span>
                    <input name="mrp" type="number" min="0.01" step="0.01" inputMode="decimal" required />
                  </label>
                </>
              )}

              {notice && <p className="pharmacy-inline-error pharmacy-form-wide" role="alert">{notice}</p>}
              <div className="pharmacy-form-actions pharmacy-form-wide">
                <button type="button" className="pharmacy-button secondary" onClick={closeModal} disabled={saving}>Cancel</button>
                <button type="submit" className="pharmacy-button primary" disabled={saving || !canWrite}>
                  {saving
                    ? 'Saving…'
                    : operation === 'receipt'
                      ? 'Record receipt'
                      : operation === 'verify'
                        ? 'Verify batch'
                        : operation === 'writeoff' ? 'Confirm write-off' : 'Create with zero stock'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
};

export default MedicalInventoryPage;
