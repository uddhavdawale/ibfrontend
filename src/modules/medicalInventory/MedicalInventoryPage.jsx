import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { canWriteInventory, getCurrentUserRole } from '../../Security/storeRoles';
import logger from '../../utils/logger';
import createSecureIdempotencyKey from '../../utils/createSecureIdempotencyKey';
import {
  formatPackStock,
  formatQuantityWithUnit,
  getApiErrorMessage,
  getInventoryUnit,
  getProductUnitConfiguration,
} from '../../utils/pharmacyUnits';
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
    const error = new Error(getApiErrorMessage(
      response.status,
      payload?.message || payload?.error || payload?.data?.message,
      `${action} failed (${response.status})`,
    ));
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

const MedicalInventoryPage = ({ medicalUnitsEnabled = false }) => {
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
  const [heldReturns, setHeldReturns] = useState([]);
  const [heldReturnsLoading, setHeldReturnsLoading] = useState(false);
  const [heldReturnsError, setHeldReturnsError] = useState('');
  const [stocktakes, setStocktakes] = useState([]);
  const [stocktakePage, setStocktakePage] = useState(0);
  const [stocktakeTotalPages, setStocktakeTotalPages] = useState(0);
  const [stocktakesLoading, setStocktakesLoading] = useState(false);
  const [stocktakesError, setStocktakesError] = useState('');
  const [expiredDisposals, setExpiredDisposals] = useState([]);
  const [expiredDisposalPage, setExpiredDisposalPage] = useState(0);
  const [expiredDisposalTotalPages, setExpiredDisposalTotalPages] = useState(0);
  const [expiredDisposalsLoading, setExpiredDisposalsLoading] = useState(false);
  const [expiredDisposalsError, setExpiredDisposalsError] = useState('');
  const [replenishment, setReplenishment] = useState([]);
  const [replenishmentLoading, setReplenishmentLoading] = useState(false);
  const [replenishmentError, setReplenishmentError] = useState('');
  const [expiryActions, setExpiryActions] = useState([]);
  const [expiryActionsLoading, setExpiryActionsLoading] = useState(false);
  const [expiryActionsError, setExpiryActionsError] = useState('');
  const [expiryCandidates, setExpiryCandidates] = useState([]);
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [operation, setOperation] = useState('receipt');
  const [targetBatch, setTargetBatch] = useState(null);
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState([]);
  const [selectedReceiptProductId, setSelectedReceiptProductId] = useState('');
  const [selectedReceiptProduct, setSelectedReceiptProduct] = useState(null);
  const [newInventoryUnit, setNewInventoryUnit] = useState('unit');
  const [productSearch, setProductSearch] = useState('');
  const [productError, setProductError] = useState('');
  const batchRequestIdRef = useRef(0);
  const movementRequestIdRef = useRef(0);
  const savingRef = useRef(false);
  const operationIdempotencyRef = useRef(null);
  const [stocktakeBatchId, setStocktakeBatchId] = useState('');
  const [stocktakeExpectedQuantity, setStocktakeExpectedQuantity] = useState('');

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

  const loadHeldReturns = useCallback(async () => {
    setHeldReturnsLoading(true);
    setHeldReturnsError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryHeldCustomerReturns);
      const payload = await readResponse(response, 'Held customer returns');
      setHeldReturns(getRows(payload));
    } catch (loadError) {
      setHeldReturns([]);
      setHeldReturnsError(loadError.message || 'Unable to load held customer returns.');
    } finally {
      setHeldReturnsLoading(false);
    }
  }, []);

  const loadStocktakes = useCallback(async (page) => {
    setStocktakesLoading(true);
    setStocktakesError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryStocktakesPage(page, PAGE_SIZE));
      const payload = await readResponse(response, 'Stocktake history');
      const pageInfo = getPageInfo(payload, PAGE_SIZE);
      setStocktakes(getRows(payload));
      setStocktakePage(pageInfo.number);
      setStocktakeTotalPages(pageInfo.totalPages);
    } catch (loadError) {
      setStocktakes([]);
      setStocktakesError(loadError.message || 'Unable to load stocktake history.');
    } finally {
      setStocktakesLoading(false);
    }
  }, []);

  const loadExpiredDisposals = useCallback(async (page) => {
    setExpiredDisposalsLoading(true);
    setExpiredDisposalsError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryExpiredDisposalsPage(page, PAGE_SIZE));
      const payload = await readResponse(response, 'Expired disposal history');
      const pageInfo = getPageInfo(payload, PAGE_SIZE);
      setExpiredDisposals(getRows(payload));
      setExpiredDisposalPage(pageInfo.number);
      setExpiredDisposalTotalPages(pageInfo.totalPages);
    } catch (loadError) {
      setExpiredDisposals([]);
      setExpiredDisposalsError(loadError.message || 'Unable to load expired disposal history.');
    } finally {
      setExpiredDisposalsLoading(false);
    }
  }, []);

  const loadReplenishment = useCallback(async () => {
    setReplenishmentLoading(true);
    setReplenishmentError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryReplenishment(0, PAGE_SIZE));
      const payload = await readResponse(response, 'Replenishment recommendations');
      setReplenishment(getRows(payload));
    } catch (loadError) {
      setReplenishment([]);
      setReplenishmentError(loadError.message || 'Unable to load replenishment recommendations.');
    } finally {
      setReplenishmentLoading(false);
    }
  }, []);

  const loadExpiryActions = useCallback(async () => {
    setExpiryActionsLoading(true);
    setExpiryActionsError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryExpiryActions({ page: 0, size: PAGE_SIZE }));
      const payload = await readResponse(response, 'Expiry action queue');
      setExpiryActions(getRows(payload));
    } catch (loadError) {
      setExpiryActions([]);
      setExpiryActionsError(loadError.message || 'Unable to load expiry actions.');
    } finally {
      setExpiryActionsLoading(false);
    }
  }, []);

  const loadExpiryCandidates = useCallback(async () => {
    try {
      const response = await apiFetch(API_ENDPOINTS.pharmacyInventoryExpiryCandidates(90, 0, PAGE_SIZE));
      const payload = await readResponse(response, 'Expiry action candidates');
      setExpiryCandidates(getRows(payload));
    } catch (loadError) {
      setExpiryCandidates([]);
      setNotice(loadError.message || 'Unable to load expiry action candidates.');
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
    if (activeView === 'heldReturns') loadHeldReturns();
    if (activeView === 'stocktakes') loadStocktakes(stocktakePage);
    if (activeView === 'disposals') loadExpiredDisposals(expiredDisposalPage);
    if (activeView === 'replenishment') loadReplenishment();
    if (activeView === 'expiryActions') loadExpiryActions();
  }, [
    activeView,
    stocktakePage,
    expiredDisposalPage,
    loadHeldReturns,
    loadStocktakes,
    loadExpiredDisposals,
    loadReplenishment,
    loadExpiryActions,
  ]);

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
          setSelectedReceiptProductId('');
          setSelectedReceiptProduct(null);
          setNewInventoryUnit('unit');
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
    setStocktakeBatchId('');
    setStocktakeExpectedQuantity('');
    setNotice('');
    setModalOpen(true);
    operationIdempotencyRef.current = null;
    if (nextOperation === 'expiryAction') loadExpiryCandidates();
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
    if (activeView === 'heldReturns') loadHeldReturns();
    if (activeView === 'stocktakes') loadStocktakes(stocktakePage);
    if (activeView === 'disposals') loadExpiredDisposals(expiredDisposalPage);
    if (activeView === 'replenishment') loadReplenishment();
    if (activeView === 'expiryActions') loadExpiryActions();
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
        `Write off ${formatQuantityWithUnit(quantity, getInventoryUnit(targetBatch))} from ${getBatchName(targetBatch)} · ${targetBatch.batchNumber || 'batch'}? This cannot be undone.`,
      );
      if (!confirmed) return;
      payload = { quantity, reason };
    } else if (operation === 'stocktake') {
      const batchId = Number(formData.get('batchId'));
      const expectedQuantity = Number(formData.get('expectedQuantity'));
      const countedQuantity = Number(formData.get('countedQuantity'));
      if (!Number.isSafeInteger(batchId) || batchId <= 0
        || !Number.isSafeInteger(expectedQuantity) || expectedQuantity < 0
        || !Number.isSafeInteger(countedQuantity) || countedQuantity < 0) {
        setNotice('Enter valid batch and expected/count quantities.');
        return;
      }
      payload = { reason, items: [{ batchId, expectedQuantity, countedQuantity }] };
    } else if (operation === 'release') {
      const batchNumber = String(formData.get('batchNumber') || '').trim();
      const expiryDate = String(formData.get('expiryDate') || '').trim();
      const inspectionNote = String(formData.get('inspectionNote') || '').trim();
      if (!targetBatch?.id || !batchNumber || batchNumber.length > 100
        || !expiryDate || !Number.isSafeInteger(quantity) || quantity <= 0
        || quantity > Number(targetBatch?.remainingQuantity ?? targetBatch?.availableQuantity ?? 0)
        || !inspectionNote) {
        setNotice('Enter the inspected batch, expiry, quantity, and note. Quantity cannot exceed held stock.');
        return;
      }
      payload = { batchNumber, expiryDate, quantity, inspectionNote };
    } else if (operation === 'dispose') {
      const disposalMethod = String(formData.get('disposalMethod') || '').trim();
      const disposalReference = String(formData.get('disposalReference') || '').trim();
      if (!targetBatch?.id || !Number.isSafeInteger(quantity) || quantity <= 0
        || quantity > Number(targetBatch?.availableQuantity)
        || !reason || reason.length > 350
        || !['APPROVED_DISPOSAL_PROVIDER', 'INTERNAL_DESTRUCTION', 'OTHER'].includes(disposalMethod)) {
        setNotice('Enter a valid disposal quantity, method, and reason of 350 characters or fewer.');
        return;
      }
      payload = { quantity, disposalMethod, reason };
      if (disposalReference) payload.disposalReference = disposalReference;
    } else if (operation === 'expiryAction') {
      const batchId = Number(formData.get('batchId'));
      const assignedUserIdValue = String(formData.get('assignedUserId') || '').trim();
      const dueDate = String(formData.get('dueDate') || '').trim();
      const note = String(formData.get('note') || '').trim();
      if (!Number.isSafeInteger(batchId) || batchId <= 0 || !dueDate
        || dueDate < new Date().toISOString().slice(0, 10)
        || note.length > 500) {
        setNotice('Select a batch and enter a valid due date and operational note.');
        return;
      }
      payload = { batchId, dueDate };
      if (assignedUserIdValue) payload.assignedUserId = Number(assignedUserIdValue);
      if (note) payload.note = note;
    } else {
      const name = String(formData.get('name') || '').trim();
      const category = String(formData.get('category') || '').trim() || 'Medicine';
      const hsnSac = String(formData.get('hsnSac') || '').trim();
      const price = Number(formData.get('price'));
      const mrp = Number(formData.get('mrp'));
      const units = getProductUnitConfiguration({
        inventoryUnit: formData.get('inventoryUnit') ?? newInventoryUnit,
        purchaseUnit: formData.get('purchaseUnit'),
        unitsPerPurchaseUnit: formData.get('unitsPerPurchaseUnit'),
      });
      if (!name || name.length > 150 || !Number.isFinite(price) || price <= 0
        || !Number.isFinite(mrp) || mrp <= 0
        || (medicalUnitsEnabled && (
          !String(formData.get('inventoryUnit') || '').trim()
          || !String(formData.get('purchaseUnit') || '').trim()
          || !Number.isSafeInteger(Number(formData.get('unitsPerPurchaseUnit')))
          || Number(formData.get('unitsPerPurchaseUnit')) <= 0
        ))) {
        setNotice(medicalUnitsEnabled
          ? 'Enter a medicine name, valid prices, the stock and supplier units, and how many stock units are in one supplier unit.'
          : 'Enter a medicine name and valid selling price and MRP.');
        return;
      }
      payload = {
        name,
        category,
        hsnSac,
        price,
        mrp,
        quantity: 0,
        minStock: 0,
        inventoryUnit: units.inventoryUnit,
        purchaseUnit: units.purchaseUnit,
        unitsPerPurchaseUnit: units.unitsPerPurchaseUnit,
      };
    }

    let idempotencyKey;
    const requestFingerprint = JSON.stringify({ operation, batchId: targetBatch?.id ?? null, payload });
    if (['receipt', 'verify', 'stocktake', 'release', 'dispose'].includes(operation)) {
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
            : operation === 'stocktake'
              ? API_ENDPOINTS.pharmacyInventoryStocktakes
              : operation === 'release'
                ? API_ENDPOINTS.pharmacyInventoryReleaseCustomerReturn(targetBatch.id)
                : operation === 'dispose'
                  ? API_ENDPOINTS.pharmacyInventoryDisposeExpired(targetBatch.id)
                  : operation === 'expiryAction'
                    ? API_ENDPOINTS.pharmacyInventoryExpiryActionCreate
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
          : operation === 'writeoff'
            ? 'Batch write-off'
            : operation === 'expiryAction'
              ? 'Expiry action create'
              : 'Medicine product creation');
      operationIdempotencyRef.current = null;
      setModalOpen(false);
      setTargetBatch(null);
      setNotice(operation === 'receipt'
        ? 'Stock receipt recorded. The server will include it in saleable stock only after validation.'
        : operation === 'verify'
          ? 'Legacy batch verification recorded.'
          : operation === 'writeoff'
            ? 'Batch write-off recorded.'
            : operation === 'stocktake'
              ? 'Physical stocktake recorded.'
              : operation === 'release'
                ? 'Customer-return inspection recorded and saleable stock refreshed.'
                : operation === 'dispose'
                  ? 'Expired-stock disposal recorded.'
                  : operation === 'expiryAction'
                    ? 'Expiry follow-up action created.'
                    : `Medicine added with zero stock. Record a receipt to add a saleable batch.${operation === 'product' && medicalUnitsEnabled ? ` Sale price and MRP are per ${newInventoryUnit}.` : ''}`);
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
      : operation === 'writeoff'
        ? 'Write off stock'
        : operation === 'stocktake'
          ? 'Record physical stock count'
          : operation === 'release'
            ? 'Inspect and release customer return'
            : operation === 'dispose'
              ? 'Dispose expired stock'
              : operation === 'expiryAction'
                ? 'Create expiry follow-up'
                : 'Add medicine';
  const selectedStocktakeBatch = batches.find((batch) => String(batch.id) === String(stocktakeBatchId));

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
          {canWrite && (
            <button type="button" className="pharmacy-button secondary" onClick={() => openOperation('stocktake')}>
              Physical count
            </button>
          )}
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
          {canWrite && (
            <>
              <button type="button" className={activeView === 'heldReturns' ? 'selected' : ''} onClick={() => setActiveView('heldReturns')}>Customer returns</button>
              <button type="button" className={activeView === 'stocktakes' ? 'selected' : ''} onClick={() => setActiveView('stocktakes')}>Stocktakes</button>
              <button type="button" className={activeView === 'disposals' ? 'selected' : ''} onClick={() => setActiveView('disposals')}>Expired disposals</button>
              <button type="button" className={activeView === 'replenishment' ? 'selected' : ''} onClick={() => setActiveView('replenishment')}>Replenishment</button>
              <button type="button" className={activeView === 'expiryActions' ? 'selected' : ''} onClick={() => setActiveView('expiryActions')}>Expiry actions</button>
            </>
          )}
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
                        <td data-label="Available">
                          {formatQuantityWithUnit(batch.availableQuantity, getInventoryUnit(batch))}
                          {formatPackStock(batch) && <small className="pharmacy-row-note">{formatPackStock(batch)}</small>}
                        </td>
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
                          {Number(batch.availableQuantity) > 0
                            && batch.expiryDate
                            && new Date(`${String(batch.expiryDate).slice(0, 10)}T00:00:00`) < new Date(new Date().setHours(0, 0, 0, 0))
                            && canWrite && (
                              <button type="button" className="pharmacy-text-button danger" onClick={() => openOperation('dispose', batch)}>
                                Dispose expired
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
        ) : activeView === 'movements' ? (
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
                      <td data-label="Quantity">{formatQuantityWithUnit(movement.deltaQuantity ?? movement.quantityDelta ?? movement.quantityChange ?? movement.quantity ?? movement.signedQuantity, getInventoryUnit(movement))}</td>
                      <td data-label="Balance after">{formatQuantityWithUnit(movement.afterQuantity ?? movement.quantityAfter ?? movement.balanceAfter, getInventoryUnit(movement))}</td>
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
        ) : activeView === 'heldReturns' ? (
          <div role="tabpanel" aria-label="Held customer returns">
            {heldReturnsError && <div className="pharmacy-inline-error" role="alert"><span>{heldReturnsError}</span><button type="button" onClick={loadHeldReturns}>Retry</button></div>}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead><tr><th>Medicine / batch</th><th>Held quantity</th><th>Return reference</th><th>Action</th></tr></thead>
                <tbody>
                  {heldReturns.map((item) => (
                    <tr key={item.id || item.batchId}>
                      <td><strong>{item.productName || item.product?.name || 'Medicine'}</strong><br /><small>{item.batchNumber || `Batch ${item.batchId}`}</small></td>
                      <td>{formatQuantityWithUnit(item.remainingQuantity ?? item.heldQuantity ?? item.availableQuantity, getInventoryUnit(item))}</td>
                      <td>{item.returnReference || item.originalReturnReference || item.referenceId || '—'}</td>
                      <td>{canWrite &&                       <button type="button" className="pharmacy-text-button" onClick={() => openOperation('release', {
                        ...item,
                        id: item.batchId || item.id,
                        remainingQuantity: item.remainingQuantity ?? item.heldQuantity ?? item.availableQuantity,
                      })}>Inspect and release</button>}</td>
                    </tr>
                  ))}
                  {!heldReturnsLoading && heldReturns.length === 0 && <tr><td className="pharmacy-empty-cell" colSpan="4">No customer-return stock is awaiting inspection.</td></tr>}
                  {heldReturnsLoading && <tr><td className="pharmacy-empty-cell" colSpan="4">Loading held returns…</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeView === 'stocktakes' ? (
          <div role="tabpanel" aria-label="Stocktake history">
            {stocktakesError && <div className="pharmacy-inline-error" role="alert"><span>{stocktakesError}</span><button type="button" onClick={() => loadStocktakes(stocktakePage)}>Retry</button></div>}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead><tr><th>Date</th><th>Reason</th><th>Lines</th><th>Reference</th></tr></thead>
                <tbody>
                  {stocktakes.map((item) => (
                    <tr key={item.id}><td>{formatTimestamp(item.createdAt || item.stocktakeDate)}</td><td>{item.reason || '—'}</td><td>{item.items?.length ?? item.lineCount ?? '—'}</td><td>{item.id}</td></tr>
                  ))}
                  {!stocktakesLoading && stocktakes.length === 0 && <tr><td className="pharmacy-empty-cell" colSpan="4">No physical counts have been recorded.</td></tr>}
                  {stocktakesLoading && <tr><td className="pharmacy-empty-cell" colSpan="4">Loading stocktake history…</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="pharmacy-pagination"><span>Page {stocktakeTotalPages ? stocktakePage + 1 : 0} of {stocktakeTotalPages || 0}</span><div><button type="button" disabled={stocktakePage <= 0} onClick={() => setStocktakePage((page) => page - 1)}>Previous</button><button type="button" disabled={!stocktakeTotalPages || stocktakePage + 1 >= stocktakeTotalPages} onClick={() => setStocktakePage((page) => page + 1)}>Next</button></div></div>
          </div>
        ) : activeView === 'replenishment' ? (
          <div role="tabpanel" aria-label="Replenishment recommendations">
            {replenishmentError && (
              <div className="pharmacy-inline-error" role="alert">
                <span>{replenishmentError}</span>
                <button type="button" onClick={loadReplenishment}>Retry</button>
              </div>
            )}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead><tr><th>Medicine</th><th>Minimum</th><th>Saleable</th><th>Suggested order</th><th>Review</th></tr></thead>
                <tbody>
                  {replenishment.map((item) => (
                    <tr key={item.productId}>
                      <td><strong>{item.productName}</strong><br /><small>{item.sku || `Product ${item.productId}`}</small></td>
                      <td>{formatQuantityWithUnit(item.minimumStock, getInventoryUnit(item))}</td>
                      <td>{formatQuantityWithUnit(item.saleableQuantity, getInventoryUnit(item))}</td>
                      <td>{formatQuantityWithUnit(item.suggestedOrderQuantity, getInventoryUnit(item))}</td>
                      <td>
                        {item.reviewRequired
                          ? <span className="pharmacy-status-pill danger">Reconcile stock first</span>
                          : <span className="pharmacy-status-pill success">Review before ordering</span>}
                      </td>
                    </tr>
                  ))}
                  {!replenishmentLoading && !replenishmentError && replenishment.length === 0 && (
                    <tr><td className="pharmacy-empty-cell" colSpan="5">No configured products are below minimum stock.</td></tr>
                  )}
                  {replenishmentLoading && <tr><td className="pharmacy-empty-cell" colSpan="5">Loading replenishment advice…</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="pharmacy-workflow-hint">This is advisory only. Create purchase orders separately in Supplier procurement.</p>
          </div>
        ) : activeView === 'expiryActions' ? (
          <div role="tabpanel" aria-label="Expiry action queue">
            {canWrite && (
              <div className="pharmacy-filter-row">
                <button type="button" className="pharmacy-button primary" onClick={() => openOperation('expiryAction')}>
                  Create expiry action
                </button>
              </div>
            )}
            {expiryActionsError && (
              <div className="pharmacy-inline-error" role="alert">
                <span>{expiryActionsError}</span>
                <button type="button" onClick={loadExpiryActions}>Retry</button>
              </div>
            )}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead><tr><th>Medicine / batch</th><th>Status</th><th>Assignee</th><th>Due date</th><th>Note</th><th>Version</th></tr></thead>
                <tbody>
                  {expiryActions.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.batch?.productName || item.productName || 'Medicine'}</strong><br /><small>{item.batch?.batchNumber || item.batchNumber || '—'}</small></td>
                      <td>{item.status || '—'}</td>
                      <td>{item.assignedUserName || item.assignedUserId || 'Unassigned'}</td>
                      <td>{formatDate(item.dueDate)}</td>
                      <td>{item.note || '—'}</td>
                      <td>{item.version ?? '—'}</td>
                    </tr>
                  ))}
                  {!expiryActionsLoading && !expiryActionsError && expiryActions.length === 0 && (
                    <tr><td className="pharmacy-empty-cell" colSpan="6">No expiry follow-up actions match this view.</td></tr>
                  )}
                  {expiryActionsLoading && <tr><td className="pharmacy-empty-cell" colSpan="6">Loading expiry action queue…</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="pharmacy-workflow-hint">Candidates and actions use optimistic versions. Refresh before creating or updating an active action.</p>
          </div>
        ) : (
          <div role="tabpanel" aria-label="Expired disposal history">
            {expiredDisposalsError && <div className="pharmacy-inline-error" role="alert"><span>{expiredDisposalsError}</span><button type="button" onClick={() => loadExpiredDisposals(expiredDisposalPage)}>Retry</button></div>}
            <div className="pharmacy-table-wrap">
              <table className="pharmacy-table">
                <thead><tr><th>Date</th><th>Medicine / batch</th><th>Disposed</th><th>Method</th><th>Reference</th></tr></thead>
                <tbody>
                  {expiredDisposals.map((item) => (
                    <tr key={item.id}><td>{formatTimestamp(item.createdAt || item.disposedAt)}</td><td><strong>{item.productName || 'Medicine'}</strong><br /><small>{item.batchNumber || '—'}</small></td><td>{formatQuantityWithUnit(item.disposedQuantity ?? item.quantity, getInventoryUnit(item))}</td><td>{item.disposalMethod || '—'}</td><td>{item.disposalReference || '—'}</td></tr>
                  ))}
                  {!expiredDisposalsLoading && expiredDisposals.length === 0 && <tr><td className="pharmacy-empty-cell" colSpan="5">No expired-stock disposals have been recorded.</td></tr>}
                  {expiredDisposalsLoading && <tr><td className="pharmacy-empty-cell" colSpan="5">Loading disposal history…</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="pharmacy-pagination"><span>Page {expiredDisposalTotalPages ? expiredDisposalPage + 1 : 0} of {expiredDisposalTotalPages || 0}</span><div><button type="button" disabled={expiredDisposalPage <= 0} onClick={() => setExpiredDisposalPage((page) => page - 1)}>Previous</button><button type="button" disabled={!expiredDisposalTotalPages || expiredDisposalPage + 1 >= expiredDisposalTotalPages} onClick={() => setExpiredDisposalPage((page) => page + 1)}>Next</button></div></div>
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
            {operation === 'stocktake' && (
              <p className="pharmacy-modal-guidance">
                Start from the system quantity shown for the physical lot. If stock changed before submission, refresh and recount rather than using stale quantities.
              </p>
            )}
            {operation === 'release' && (
              <p className="pharmacy-modal-guidance">
                Inspect the physical pack before release. Only inspected quantity becomes saleable; the customer refund remains a separate workflow.
              </p>
            )}
            {operation === 'dispose' && (
              <p className="pharmacy-modal-guidance">
                Record only expired, positive-quantity stock removed through an approved process. This does not create supplier credit.
              </p>
            )}
            {operation === 'expiryAction' && (
              <p className="pharmacy-modal-guidance">
                Assign an operational follow-up to a positive, saleable batch that is approaching expiry. Keep notes non-clinical.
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
                    <select
                      name="productId"
                      required
                      value={selectedReceiptProductId}
                      onChange={(event) => {
                        const nextProductId = event.target.value;
                        setSelectedReceiptProductId(nextProductId);
                        setSelectedReceiptProduct(products.find((product) => String(product.id ?? product.productId) === nextProductId) || null);
                      }}
                    >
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
                    <span>Quantity received ({getInventoryUnit(selectedReceiptProduct)})</span>
                    <input name="quantity" type="number" min="1" step="1" inputMode="numeric" required />
                  </label>
                  <label>
                    <span>Purchase price per {getInventoryUnit(selectedReceiptProduct)} (optional)</span>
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
                    <span>Physically verified quantity ({getInventoryUnit(targetBatch)})</span>
                    <input name="quantity" type="number" min="1" step="1" inputMode="numeric" required />
                  </label>
                </>
              )}

              {operation === 'writeoff' && (
                <>
                  <label>
                    <span>Quantity to write off ({getInventoryUnit(targetBatch)})</span>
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
                  {medicalUnitsEnabled && (
                    <>
                      <label>
                        <span>Unit you stock and sell (e.g., tablet, bottle, piece)</span>
                        <input
                          name="inventoryUnit"
                          value={newInventoryUnit}
                          onChange={(event) => setNewInventoryUnit(event.target.value)}
                          required
                        />
                      </label>
                      <label>
                        <span>Unit on supplier invoice (e.g., strip, box, carton)</span>
                        <input name="purchaseUnit" defaultValue="unit" placeholder="e.g., strip, box, carton" required />
                      </label>
                      <label>
                        <span>Stock units per supplier unit (e.g., tablets per strip)</span>
                        <input name="unitsPerPurchaseUnit" type="number" min="1" step="1" defaultValue="1" placeholder="e.g., 10" required />
                      </label>
                      <p className="pharmacy-modal-guidance pharmacy-form-wide" role="note">
                        Count stock and set MRP/selling price using the stock-and-sale unit. Enter how many of those units come in one supplier pack. Use 1 when both units are the same.
                      </p>
                      <details className="pharmacy-unit-examples pharmacy-form-wide">
                        <summary>Examples for common medical products</summary>
                        <ul>
                          <li><strong>Tablets or capsules:</strong> If dispensing individual tablets from a strip of 10, use tablet as the stock unit, strip as the supplier unit, and enter 10. If buying a box of 10 strips and selling tablets, enter 100. If selling strips, use strip as the stock unit and enter the number of strips in the box.</li>
                          <li><strong>Liquid medicine:</strong> If selling whole bottles, use bottle as the stock unit and enter the number of bottles in a carton. If tracking and selling by mL, use mL as the stock unit, bottle as the supplier unit, and enter the bottle volume; prices must then be per mL.</li>
                          <li><strong>Injections:</strong> If selling whole vials or ampoules, use vial or ampoule as the stock unit, box as the supplier unit, and enter the count in one box.</li>
                          <li><strong>Creams or ointments:</strong> If selling whole tubes, use tube as the stock unit and enter tubes per box. If dispensing by gram, use g as the stock unit, tube as the supplier unit, and enter grams per tube; prices must then be per gram.</li>
                          <li><strong>Medical supplies:</strong> For items sold individually, use piece or pair as the stock unit and box/carton as the supplier unit; enter the number of pieces or pairs. If sold as a sealed pack, use pack as the stock unit and enter 1 when the supplier unit is also a pack.</li>
                        </ul>
                      </details>
                    </>
                  )}
                  <label>
                    <span>Selling price per {newInventoryUnit} (₹)</span>
                    <input name="price" type="number" min="0.01" step="0.01" inputMode="decimal" required />
                  </label>
                  <label>
                    <span>MRP per {newInventoryUnit} (₹)</span>
                    <input name="mrp" type="number" min="0.01" step="0.01" inputMode="decimal" required />
                  </label>
                </>
              )}

              {operation === 'stocktake' && (
                <>
                  <label>
                    <span>Batch</span>
                    <select
                      name="batchId"
                      required
                      value={stocktakeBatchId}
                      onChange={(event) => {
                        const nextBatchId = event.target.value;
                        setStocktakeBatchId(nextBatchId);
                        const selectedBatch = batches.find((batch) => String(batch.id) === String(nextBatchId));
                        setStocktakeExpectedQuantity(selectedBatch?.availableQuantity ?? '');
                      }}
                    >
                      <option value="" disabled>Select a batch</option>
                      {batches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {getBatchName(batch)} · {batch.batchNumber || `Batch ${batch.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>System quantity before count ({getInventoryUnit(selectedStocktakeBatch)})</span>
                    <input name="expectedQuantity" type="number" min="0" step="1" value={stocktakeExpectedQuantity} readOnly required />
                  </label>
                  <label>
                    <span>Physically counted quantity ({getInventoryUnit(selectedStocktakeBatch)})</span>
                    <input name="countedQuantity" type="number" min="0" step="1" required />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Reason</span>
                    <textarea name="reason" maxLength="350" rows="3" required placeholder="For example: Month-end physical count" />
                  </label>
                </>
              )}

              {operation === 'expiryAction' && (
                <>
                  <label className="pharmacy-form-wide">
                    <span>Batch candidate</span>
                    <select name="batchId" required defaultValue="">
                      <option value="" disabled>Select an expiring batch</option>
                      {expiryCandidates.map((candidate) => (
                        <option key={candidate.batchId || candidate.id} value={candidate.batchId || candidate.id}>
                          {candidate.productName || 'Medicine'} · {candidate.batchNumber || 'Batch'} · expires {formatDate(candidate.expiryDate)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Assigned user ID (optional)</span>
                    <input name="assignedUserId" type="number" min="1" step="1" inputMode="numeric" />
                  </label>
                  <label>
                    <span>Due date</span>
                    <input name="dueDate" type="date" min={new Date().toISOString().slice(0, 10)} required />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Operational note</span>
                    <textarea name="note" maxLength="500" rows="3" placeholder="For example: Check return eligibility and separate from shelf stock" />
                  </label>
                </>
              )}

              {operation === 'release' && (
                <>
                  <label>
                    <span>Manufacturer batch number</span>
                    <input name="batchNumber" defaultValue={targetBatch?.batchNumber || ''} maxLength="100" required />
                  </label>
                  <label>
                    <span>Expiry date</span>
                    <input name="expiryDate" type="date" defaultValue={targetBatch?.expiryDate || ''} min={new Date().toISOString().slice(0, 10)} required />
                  </label>
                  <label>
                    <span>Inspected quantity ({getInventoryUnit(targetBatch)})</span>
                    <input name="quantity" type="number" min="1" max={targetBatch?.remainingQuantity ?? targetBatch?.availableQuantity} step="1" required />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Inspection note</span>
                    <textarea name="inspectionNote" maxLength="350" rows="3" required placeholder="Record the pack, seal, and inspection result" />
                  </label>
                </>
              )}

              {operation === 'dispose' && (
                <>
                  <label>
                    <span>Quantity to dispose ({getInventoryUnit(targetBatch)})</span>
                    <input name="quantity" type="number" min="1" max={targetBatch?.availableQuantity} step="1" required />
                  </label>
                  <label>
                    <span>Disposal method</span>
                    <select name="disposalMethod" required defaultValue="">
                      <option value="" disabled>Select method</option>
                      <option value="APPROVED_DISPOSAL_PROVIDER">Approved disposal provider</option>
                      <option value="INTERNAL_DESTRUCTION">Internal destruction</option>
                      <option value="OTHER">Other approved process</option>
                    </select>
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Reason</span>
                    <textarea name="reason" maxLength="350" rows="3" required placeholder="For example: Expired stock removed from shelf" />
                  </label>
                  <label className="pharmacy-form-wide">
                    <span>Disposal reference (optional)</span>
                    <input name="disposalReference" maxLength="120" />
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
                        : operation === 'writeoff'
                          ? 'Confirm write-off'
                          : operation === 'stocktake'
                            ? 'Record physical count'
                            : operation === 'release'
                              ? 'Release inspected stock'
                              : operation === 'dispose'
                                ? 'Confirm disposal'
                                : operation === 'expiryAction'
                                  ? 'Create expiry action'
                                  : 'Create with zero stock'}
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
