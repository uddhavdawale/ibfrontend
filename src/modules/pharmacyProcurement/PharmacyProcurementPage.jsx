import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { canAccessBilling, canAccessRetailInventoryHistory, canWriteInventory, canWritePharmacyProcurement, getCurrentUserRole } from '../../Security/storeRoles';
import createSecureIdempotencyKey from '../../utils/createSecureIdempotencyKey';
import {
  buildPurchaseOrderLinePayload,
  formatQuantityWithUnit,
  formatReceivedQuantities,
  generatePurchaseOrderNumber,
  generateSupplierInvoiceReference,
  getApiErrorMessage,
  getInventoryUnit,
  getProductUnitConfiguration,
} from '../../utils/pharmacyUnits';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrder,
  getSupplierPayables,
  invoicePurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  paymentPurchaseOrder,
  receiptPurchaseOrder,
  returnPurchaseOrder,
  saveSupplier,
} from './pharmacyProcurementService';
import {
  cancelRetailPurchaseOrder,
  createRetailPurchaseOrder,
  getRetailPurchaseOrderNumber,
  getRetailSupplierInvoiceNumber,
  getRetailPurchaseOrder,
  getRetailSupplierLedger,
  getRetailSupplierPayables,
  listRetailPurchaseOrders,
  listRetailSuppliers,
  payRetailSupplier,
  receiveRetailPurchaseOrder,
  recordRetailSupplierInvoice,
  returnRetailPurchaseOrder,
  saveRetailSupplier,
  searchRetailProducts,
} from '../retailProcurement/retailProcurementService.js';
import {
  buildRetailPurchaseOrderLine,
  getRetailPage,
  isRetailPurchaseOrderNumber,
  isRetailSupplierInvoiceNumber,
} from '../retailProcurement/retailProcurementUtils.js';
import './PharmacyProcurementPage.css';

const PAGE_SIZE = 50;
const pharmacyService = {
  cancelPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrder,
  getSupplierPayables,
  invoicePurchaseOrder,
  listPurchaseOrders,
  listSuppliers,
  paymentPurchaseOrder,
  receiptPurchaseOrder,
  returnPurchaseOrder,
  saveSupplier,
};
const retailService = {
  cancelPurchaseOrder: cancelRetailPurchaseOrder,
  createPurchaseOrder: createRetailPurchaseOrder,
  getPurchaseOrderNumber: getRetailPurchaseOrderNumber,
  getSupplierInvoiceNumber: getRetailSupplierInvoiceNumber,
  getPurchaseOrder: getRetailPurchaseOrder,
  getSupplierLedger: getRetailSupplierLedger,
  getSupplierPayables: getRetailSupplierPayables,
  invoicePurchaseOrder: recordRetailSupplierInvoice,
  listPurchaseOrders: listRetailPurchaseOrders,
  listSuppliers: listRetailSuppliers,
  paymentPurchaseOrder: payRetailSupplier,
  receiptPurchaseOrder: receiveRetailPurchaseOrder,
  returnPurchaseOrder: returnRetailPurchaseOrder,
  saveSupplier: saveRetailSupplier,
};

const formatMoney = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }) : '—';
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN');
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
  ];
  return candidates.find(Array.isArray) || [];
};

const getPageInfo = (payload) => {
  const page = payload?.page ?? payload?.data?.page ?? payload?.data ?? payload;
  return {
    number: Math.max(0, Number(page?.number ?? page?.page ?? 0) || 0),
    totalPages: Math.max(0, Number(page?.totalPages ?? 0) || 0),
  };
};

const statusClass = (status) => {
  const value = String(status || '').toUpperCase();
  if (value === 'CANCELLED') return 'cancelled';
  if (value === 'RECEIVED') return 'received';
  if (value === 'PARTIALLY_RECEIVED') return 'partial';
  return '';
};

const getReceiptLines = (receipt) => {
  const record = receipt?.receipt ?? receipt?.grn ?? receipt?.data?.receipt ?? receipt?.data ?? receipt;
  const lines = record?.items ?? record?.receiptItems ?? record?.lines;
  return Array.isArray(lines) ? lines : [];
};

const readJson = async (response, action) => {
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
    throw new Error(getApiErrorMessage(
      response.status,
      payload?.message || payload?.error || payload?.data?.message,
      `${action} failed (${response.status})`,
    ));
  }
  return payload?.data ?? payload;
};

const Modal = ({ title, onClose, children }) => (
  <div className="procurement-modal-backdrop" role="presentation" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="procurement-modal" role="dialog" aria-modal="true" aria-label={title}>
      <header className="procurement-modal-header">
        <h2>{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close dialog">×</button>
      </header>
      <div className="procurement-modal-body">{children}</div>
    </section>
  </div>
);

const PharmacyProcurementPage = ({ retail = false, businessCategory = 'GENERAL' }) => {
  const navigate = useNavigate();
  const procurementService = retail ? retailService : pharmacyService;
  const role = getCurrentUserRole();
  const canWrite = canWritePharmacyProcurement(role);
  const canViewStockHistory = retail && canAccessRetailInventoryHistory(role);
  const canViewAccounts = canAccessBilling(role) || canWriteInventory(role);
  const [suppliers, setSuppliers] = useState([]);
  const [supplierPage, setSupplierPage] = useState(0);
  const [supplierTotalPages, setSupplierTotalPages] = useState(0);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [payables, setPayables] = useState(null);
  const [supplierLedger, setSupplierLedger] = useState(null);
  const [ledgerPage, setLedgerPage] = useState(0);
  const [orders, setOrders] = useState([]);
  const [orderPage, setOrderPage] = useState(0);
  const [orderTotalPages, setOrderTotalPages] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState(null);
  const [saving, setSaving] = useState(false);
  const [receiptConfirmation, setReceiptConfirmation] = useState(null);
  const savingRef = useRef(false);

  const refreshSupplierList = useCallback(async (page = 0) => {
    try {
      const payload = await procurementService.listSuppliers(page, PAGE_SIZE);
      setSuppliers(getRows(payload));
      const info = getPageInfo(payload);
      setSupplierPage(info.number);
      setSupplierTotalPages(info.totalPages);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [procurementService]);

  const refreshOrders = useCallback(async (page = 0, supplierId = selectedSupplierId) => {
    setLoading(true);
    setError('');
    try {
      const payload = await procurementService.listPurchaseOrders(page, PAGE_SIZE, supplierId);
      setOrders(getRows(payload));
      const info = getPageInfo(payload);
      setOrderPage(info.number);
      setOrderTotalPages(info.totalPages);
    } catch (loadError) {
      setError(loadError.message);
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [procurementService, selectedSupplierId]);

  const refreshOrderDetail = useCallback(async (orderId) => {
    if (!orderId) return;
    try {
      setOrder(await procurementService.getPurchaseOrder(orderId));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [procurementService]);

  const refreshPayables = useCallback(async (supplierId) => {
    if (!supplierId || (retail && !canViewAccounts)) {
      setPayables(null);
      return;
    }
    try {
      setPayables(await procurementService.getSupplierPayables(supplierId));
    } catch (loadError) {
      setPayables(null);
      setError(loadError.message);
    }
  }, [canViewAccounts, procurementService, retail]);

  const refreshSupplierLedger = useCallback(async (supplierId, page = 0) => {
    if (!retail || !supplierId || !canViewAccounts) {
      setSupplierLedger(null);
      return;
    }
    try {
      const ledger = await procurementService.getSupplierLedger(supplierId, page, PAGE_SIZE);
      const parsed = getRetailPage(ledger);
      setSupplierLedger({ ...ledger, entries: parsed.content, page: parsed.number, totalPages: parsed.totalPages });
      setLedgerPage(parsed.number);
    } catch (loadError) {
      setSupplierLedger(null);
      setError(loadError.message);
    }
  }, [canViewAccounts, procurementService, retail]);

  useEffect(() => { refreshSupplierList(); }, [refreshSupplierList]);
  useEffect(() => {
    refreshOrders(0, selectedSupplierId);
    refreshPayables(selectedSupplierId);
    refreshSupplierLedger(selectedSupplierId, 0);
  }, [selectedSupplierId, refreshOrders, refreshPayables, refreshSupplierLedger]);
  useEffect(() => { refreshOrderDetail(selectedOrderId); }, [selectedOrderId, refreshOrderDetail]);

  const runMutation = async (action, successMessage) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await action();
      if (modal?.type === 'receipt') setReceiptConfirmation(result || {});
      setNotice(typeof successMessage === 'function' ? successMessage(result) : successMessage);
      if (retail && ['receipt', 'return'].includes(modal?.type)) {
        window.dispatchEvent(new CustomEvent('inventory:refresh'));
      }
      await refreshSupplierList(supplierPage);
      await refreshOrders(orderPage, selectedSupplierId);
      if (selectedOrderId) await refreshOrderDetail(selectedOrderId);
      if (selectedSupplierId) await refreshPayables(selectedSupplierId);
      if (selectedSupplierId) await refreshSupplierLedger(selectedSupplierId, ledgerPage);
      setModal(null);
    } catch (mutationError) {
      if (selectedOrderId) await refreshOrderDetail(selectedOrderId);
      if (selectedSupplierId) await refreshPayables(selectedSupplierId);
      if (selectedSupplierId) await refreshSupplierLedger(selectedSupplierId, ledgerPage);
      setError(mutationError.message || 'The action could not be completed.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="procurement-page">
      <header className="procurement-header">
        <div className="procurement-header-main">
          <button className="procurement-back-button" type="button" onClick={() => navigate('/dashboard')}>
            ← Back to dashboard
          </button>
          <div className="procurement-header-copy">
            <span className="procurement-kicker">{retail
              ? `RETAIL WORKSPACE · ${businessCategory || 'GENERAL'}`
              : 'MEDICAL & PHARMA WORKSPACE'}</span>
            <h1>Supplier procurement</h1>
            <p>Manage suppliers, purchase orders, deliveries, invoices, payments, and returns.</p>
          </div>
        </div>
        {canWrite && (
          <div className="procurement-actions">
            <button className="procurement-button" type="button" onClick={() => setModal({ type: 'supplier' })}>New supplier</button>
            <button className="procurement-button primary" type="button" onClick={() => setModal({ type: 'order' })}>New purchase order</button>
          </div>
        )}
      </header>

      {notice && <div className="procurement-notice" role="status">{notice}</div>}
      {error && <div className="procurement-error" role="alert">{error}</div>}
      {receiptConfirmation && (
        <ReceiptConfirmation receipt={receiptConfirmation} />
      )}

      <div className="procurement-layout">
        <section className="procurement-panel">
          <div className="procurement-panel-inner">
            <div className="procurement-section-heading">
              <div><span className="procurement-kicker">DIRECTORY</span><h2>Suppliers</h2></div>
            </div>
            <label className="procurement-field">
              <select value={selectedSupplierId} onChange={(event) => setSelectedSupplierId(event.target.value)}>
                <option value="">All suppliers</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.active === false ? ' (inactive)' : ''}</option>)}
              </select>
            </label>
            <div className="procurement-list procurement-supplier-list">
              {suppliers.map((supplier) => (
                <button key={supplier.id} type="button" className={`procurement-list-item ${String(selectedSupplierId) === String(supplier.id) ? 'active' : ''}`} onClick={() => setSelectedSupplierId(supplier.id)}>
                  <strong>{supplier.name}</strong>
                  <span>{supplier.phone || supplier.email || (supplier.active === false ? 'Inactive supplier' : 'Active supplier')}</span>
                </button>
              ))}
              {suppliers.length === 0 && <div className="procurement-empty">No suppliers found.</div>}
            </div>
            <div className="procurement-pagination">
              <button type="button" disabled={supplierPage <= 0} onClick={() => refreshSupplierList(supplierPage - 1)}>Previous</button>
              <span>{supplierPage + 1} / {Math.max(1, supplierTotalPages)}</span>
              <button type="button" disabled={supplierPage + 1 >= supplierTotalPages} onClick={() => refreshSupplierList(supplierPage + 1)}>Next</button>
            </div>
          </div>
        </section>

        <section className="procurement-panel">
          <div className="procurement-panel-inner">
            <div className="procurement-section-heading">
              <div><span className="procurement-kicker">ORDERS</span><h2>Purchase orders</h2></div>
              <button className="procurement-button" type="button" onClick={() => refreshOrders(orderPage, selectedSupplierId)}>Refresh</button>
            </div>
            {loading && <div className="procurement-empty">Loading purchase orders…</div>}
            {!loading && (
              <div className="procurement-table-wrap">
                <table className="procurement-table">
                  <thead><tr><th>PO number</th><th>Supplier</th><th>Status</th><th>Outstanding</th></tr></thead>
                  <tbody>
                    {orders.map((item) => (
                      <tr key={item.id}>
                        <td><button className="procurement-button" type="button" onClick={() => setSelectedOrderId(item.id)}>{item.purchaseOrderNumber}</button></td>
                        <td>{item.supplierName}</td>
                        <td><span className={`procurement-status ${statusClass(item.status)}`}>{item.status}</span></td>
                        <td>{formatMoney(item.payable?.outstandingAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {orders.length === 0 && <div className="procurement-empty">No purchase orders found.</div>}
              </div>
            )}
            <div className="procurement-pagination">
              <button type="button" disabled={orderPage <= 0} onClick={() => refreshOrders(orderPage - 1, selectedSupplierId)}>Previous</button>
              <span>{orderPage + 1} / {Math.max(1, orderTotalPages)}</span>
              <button type="button" disabled={orderPage + 1 >= orderTotalPages} onClick={() => refreshOrders(orderPage + 1, selectedSupplierId)}>Next</button>
            </div>
          </div>
        </section>

        <aside className="procurement-panel">
          <div className="procurement-panel-inner">
            {order ? (
              <>
                <div className="procurement-section-heading">
                  <div><span className="procurement-kicker">ORDER DETAIL</span><h2>{order.purchaseOrderNumber}</h2></div>
                  <span className={`procurement-status ${statusClass(order.status)}`}>{order.status}</span>
                </div>
                <p>{order.supplierName}</p>
                <div className="procurement-payable">
                  <div><span>PO number</span><strong>{order.purchaseOrderNumber || '—'}</strong></div>
                  <div><span>Internal invoice reference</span><strong>{order.supplierInvoiceNumber || 'Not recorded'}</strong></div>
                </div>
                <div className="procurement-table-wrap">
                  <table className="procurement-table">
                    <thead><tr><th>Item</th><th>Ordered</th><th>Received</th><th>Returned</th><th>Unit cost</th></tr></thead>
                    <tbody>{order.items?.map((item) => {
                      const orderedUnit = item.orderedUnit || 'unit';
                      const inventoryEquivalent = item.orderedInventoryQuantity !== undefined
                        && item.orderedInventoryQuantity !== null
                        && item.inventoryUnit
                        ? ` (${formatQuantityWithUnit(item.orderedInventoryQuantity, item.inventoryUnit)})`
                        : '';
                      return (
                        <tr key={item.id}>
                          <td>{item.productName}</td>
                          <td>{formatQuantityWithUnit(item.orderedQuantity, orderedUnit)}{inventoryEquivalent}</td>
                          <td>{formatQuantityWithUnit(item.receivedQuantity, item.receivedQuantityUnit || orderedUnit)}</td>
                          <td>{formatQuantityWithUnit(item.returnedQuantity, item.returnedQuantityUnit || (retail ? item.inventoryUnit : orderedUnit))}</td>
                          <td>{formatMoney(item.unitCost)} per {item.unitCostUnit || orderedUnit}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
                <div className="procurement-payable">
                  <div><span>Invoice</span><strong>{formatMoney(retail
                    ? order.invoiceAmount ?? order.payable?.invoiceAmount ?? order.calculatedInvoiceAmount
                    : order.payable?.invoiceAmount)}</strong></div>
                  <div><span>Paid</span><strong>{formatMoney(order.payable?.paidAmount)}</strong></div>
                  <div><span>Credit</span><strong>{formatMoney(order.payable?.creditAmount)}</strong></div>
                  <div><span>Outstanding</span><strong>{formatMoney(order.payable?.outstandingAmount)}</strong></div>
                </div>
                {canWrite && (
                  <div className="procurement-actions procurement-order-actions">
                    {['ORDERED', 'PARTIALLY_RECEIVED'].includes(order.status) && <button className="procurement-button primary" type="button" onClick={() => { setReceiptConfirmation(null); setModal({ type: 'receipt', order }); }}>Receive</button>}
                    {Number(order.items?.reduce((sum, item) => sum + Number(item.receivedQuantity || 0), 0)) > 0 && !order.supplierInvoiceNumber && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'invoice', order })}>Supplier invoice</button>}
                    {order.supplierInvoiceNumber && Number(order.payable?.outstandingAmount) > 0 && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'payment', order })}>Payment</button>}
                    {order.supplierInvoiceNumber && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'return', order })}>Supplier return</button>}
                    {order.status === 'ORDERED' && <button className="procurement-button danger" type="button" onClick={() => setModal({ type: 'cancel', order })}>Cancel</button>}
                  </div>
                )}
                {(order.receipts?.length > 0 || order.payments?.length > 0 || order.returns?.length > 0) && (
                  <div className="procurement-history">
                    {order.receipts?.length > 0 && <h3>GRN history</h3>}
                    {order.receipts?.map((receipt, index) => (
                      <div key={receipt.id ?? receipt.grnNumber ?? index}>
                        <p><strong>{receipt.grnNumber}</strong> · {formatDate(receipt.receivedAt)} · {getReceiptLines(receipt).length} lines</p>
                        {canViewStockHistory && receipt.grnNumber && (
                          <button
                            type="button"
                            className="procurement-button"
                            onClick={() => {
                              const params = new URLSearchParams({
                                movementType: 'RECEIPT',
                                referenceType: 'RETAIL_PURCHASE_RECEIPT',
                                referenceId: receipt.grnNumber,
                              });
                              navigate(`/retail/inventory/history?${params}`);
                            }}
                          >
                            View receipt stock movements
                          </button>
                        )}
                        {getReceiptLines(receipt).map((item, lineIndex) => {
                          const detail = formatReceivedQuantities(item);
                          return detail ? <p key={item.id ?? item.purchaseOrderItemId ?? lineIndex}>{detail}</p> : null;
                        })}
                      </div>
                    ))}
                    {order.payments?.length > 0 && <h3>Payments</h3>}
                    {order.payments?.map((payment) => (
                      <p key={payment.id}>
                        {payment.method} · {formatMoney(payment.amount)} · {formatDate(payment.paidAt)}
                        {payment.referenceNumber ? ` · Ref: ${payment.referenceNumber}` : ''}
                        {` · PO: ${order.purchaseOrderNumber || '—'} · Invoice ref: ${order.supplierInvoiceNumber || '—'}`}
                      </p>
                    ))}
                    {order.returns?.length > 0 && <h3>Returns</h3>}
                    {order.returns?.map((item) => <p key={item.id}>{item.creditNoteNumber} · {formatMoney(item.creditAmount)}</p>)}
                  </div>
                )}
              </>
            ) : payables ? (
              <>
                <span className="procurement-kicker">SUPPLIER PAYABLE</span>
                <h2>{payables.supplierName}</h2>
                <div className="procurement-payable">
                  {retail ? (
                    <>
                      <div><span>Balance</span><strong>{formatMoney(payables.balance)}</strong></div>
                      <div><span>Outstanding payable</span><strong>{formatMoney(payables.outstandingPayable)}</strong></div>
                      <div><span>Supplier credit</span><strong>{formatMoney(payables.supplierCredit)}</strong></div>
                    </>
                  ) : (
                    <>
                      <div><span>Invoice</span><strong>{formatMoney(payables.invoiceAmount)}</strong></div>
                      <div><span>Paid</span><strong>{formatMoney(payables.paidAmount)}</strong></div>
                      <div><span>Credit</span><strong>{formatMoney(payables.creditAmount)}</strong></div>
                      <div><span>Outstanding</span><strong>{formatMoney(payables.outstandingAmount)}</strong></div>
                    </>
                  )}
                </div>
                {retail && (
                  <div className="procurement-history">
                    <h3>Supplier ledger</h3>
                    {supplierLedger?.entries?.map((entry) => (
                      <div key={entry.id}>
                        <p><strong>{entry.entryType}</strong> · {formatDate(entry.transactionDate)}</p>
                        <p>{entry.description}</p>
                        <p>Movement: {formatMoney(entry.balanceDelta)} · Balance: {formatMoney(entry.runningBalance)}</p>
                      </div>
                    ))}
                    {!supplierLedger?.entries?.length && <p>No ledger entries recorded.</p>}
                    {supplierLedger?.totalPages > 1 && (
                      <div className="procurement-pagination">
                        <button type="button" disabled={ledgerPage <= 0} onClick={() => refreshSupplierLedger(selectedSupplierId, ledgerPage - 1)}>Previous</button>
                        <span>{ledgerPage + 1} / {supplierLedger.totalPages}</span>
                        <button type="button" disabled={ledgerPage + 1 >= supplierLedger.totalPages} onClick={() => refreshSupplierLedger(selectedSupplierId, ledgerPage + 1)}>Next</button>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : <div className="procurement-empty">Select an order or supplier to review details.</div>}
          </div>
        </aside>
      </div>

      {modal && <ProcurementModal modal={modal} suppliers={suppliers} selectedSupplierId={selectedSupplierId} saving={saving} retail={retail} canAddProduct={canWrite && canWriteInventory(role)} procurementService={procurementService} onClose={() => setModal(null)} runMutation={runMutation} />}
    </div>
  );
};

const ReceiptConfirmation = ({ receipt }) => {
  const details = getReceiptLines(receipt)
    .map((item) => formatReceivedQuantities(item))
    .filter(Boolean);

  return (
    <div className="procurement-notice" role="status">
      {details.length > 0
        ? details.map((detail, index) => <p key={`${detail}-${index}`}>{detail}</p>)
        : <p>Delivery was saved, but the server response did not include both the received and inventory-unit quantities.</p>}
    </div>
  );
};

const ProcurementModal = ({ modal, suppliers, selectedSupplierId, saving, retail, canAddProduct, procurementService, onClose, runMutation }) => {
  const [supplierForm, setSupplierForm] = useState({
    name: '', contactName: '', phone: '', email: '', gstin: '', address: '', active: true,
    openingBalance: '', openingBalanceType: 'PAYABLE', openingBalanceDate: new Date().toISOString().slice(0, 10),
  });
  const [orderForm, setOrderForm] = useState(() => ({
    supplierId: selectedSupplierId || '',
    purchaseOrderNumber: retail ? '' : generatePurchaseOrderNumber(),
    notes: '',
    items: [{ productId: '', quantity: '', unitCost: '', taxRate: '0' }],
  }));
  const [purchaseOrderNumberLoading, setPurchaseOrderNumberLoading] = useState(false);
  const [purchaseOrderNumberError, setPurchaseOrderNumberError] = useState('');
  const [supplierInvoiceNumberLoading, setSupplierInvoiceNumberLoading] = useState(false);
  const [supplierInvoiceNumberError, setSupplierInvoiceNumberError] = useState('');
  const [medicineForm, setMedicineForm] = useState(() => ({
    name: '', category: retail ? 'General' : 'Medicine', hsnSac: '', sku: '', inventoryUnit: 'unit', purchaseUnit: 'unit',
    unitsPerPurchaseUnit: '1', price: '', mrp: '',
  }));
  const [medicineModalOpen, setMedicineModalOpen] = useState(false);
  const [medicineSaving, setMedicineSaving] = useState(false);
  const [medicineError, setMedicineError] = useState('');
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState('');
  const [batches, setBatches] = useState([]);
  const [receiptForm, setReceiptForm] = useState({
    supplierDeliveryReference: '',
    items: (modal.order?.items || []).filter((item) => Number(item.receivedQuantity || 0) < Number(item.orderedQuantity)).map((item) => ({
      purchaseOrderItemId: item.id, batchNumber: '', expiryDate: '', quantity: '',
    })),
  });
  const [invoiceForm, setInvoiceForm] = useState(() => ({
    invoiceNumber: retail ? '' : generateSupplierInvoiceReference(),
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    invoiceAmount: retail && modal.order?.calculatedInvoiceAmount !== undefined
      && modal.order?.calculatedInvoiceAmount !== null
      ? String(modal.order.calculatedInvoiceAmount)
      : '',
  }));
  const [paymentForm, setPaymentForm] = useState({ amount: '', method: 'BANK_TRANSFER', referenceNumber: '' });
  const [returnForm, setReturnForm] = useState({ creditNoteNumber: '', reason: '', items: [{ purchaseOrderItemId: '', batchId: '', quantity: '' }] });
  const idempotencyKeysRef = useRef(new Map());

  useEffect(() => {
    if (modal.type !== 'order' || !retail) return undefined;
    let active = true;
    setPurchaseOrderNumberLoading(true);
    setPurchaseOrderNumberError('');
    procurementService.getPurchaseOrderNumber()
      .then((payload) => {
        const purchaseOrderNumber = payload?.purchaseOrderNumber;
        if (!isRetailPurchaseOrderNumber(purchaseOrderNumber)) {
          throw new Error('The server returned an invalid purchase order number. Close and reopen the form to try again.');
        }
        if (active) {
          setOrderForm((current) => ({ ...current, purchaseOrderNumber }));
        }
      })
      .catch((loadError) => {
        if (active) setPurchaseOrderNumberError(loadError.message || 'Purchase order number could not be loaded.');
      })
      .finally(() => {
        if (active) setPurchaseOrderNumberLoading(false);
      });
    return () => { active = false; };
  }, [modal.type, procurementService, retail]);

  useEffect(() => {
    if (modal.type !== 'invoice' || !retail) return undefined;
    let active = true;
    setSupplierInvoiceNumberLoading(true);
    setSupplierInvoiceNumberError('');
    procurementService.getSupplierInvoiceNumber()
      .then((payload) => {
        const invoiceNumber = payload?.invoiceNumber;
        if (!isRetailSupplierInvoiceNumber(invoiceNumber)) {
          throw new Error('The server returned an invalid supplier invoice reference. Close and reopen the form to try again.');
        }
        if (active) {
          setInvoiceForm((current) => ({ ...current, invoiceNumber }));
        }
      })
      .catch((loadError) => {
        if (active) setSupplierInvoiceNumberError(loadError.message || 'Supplier invoice reference could not be loaded.');
      })
      .finally(() => {
        if (active) setSupplierInvoiceNumberLoading(false);
      });
    return () => { active = false; };
  }, [modal.type, procurementService, retail]);

  useEffect(() => {
    if (modal.type !== 'order') return;
    let active = true;
    setProductsLoading(true);
    setProductsError('');
    if (retail) {
      const timer = window.setTimeout(() => {
        searchRetailProducts(productSearch.trim()).then((payload) => {
          if (active) setProducts(getRetailPage(payload).content);
        }).catch((loadError) => {
          if (!active) return;
          setProducts([]);
          setProductsError(loadError.message || 'Product list could not be loaded.');
        }).finally(() => {
          if (active) setProductsLoading(false);
        });
      }, 250);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    apiFetch(API_ENDPOINTS.productsWithSize(100)).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(getApiErrorMessage(
          response.status,
          payload?.message || payload?.error || payload?.data?.message,
          'Product list could not be loaded.',
        ));
      }
      const rows = payload?.content || payload?.items || payload?.data?.content || payload?.data?.items || payload?.data || [];
      if (active) setProducts(Array.isArray(rows) ? rows : []);
    }).catch((loadError) => {
      if (!active) return;
      setProducts([]);
      setProductsError(loadError.message || 'Product list could not be loaded.');
    }).finally(() => {
      if (active) setProductsLoading(false);
    });
    return () => { active = false; };
  }, [modal.type, productSearch, retail]);

  useEffect(() => {
    if (modal.type !== 'return' || retail) return;
    apiFetch(API_ENDPOINTS.pharmacyInventoryBatchesPage(0, 100, { includeEmpty: true }))
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) return;
        const rows = payload?.content || payload?.page?.content || payload?.data?.content || payload?.data || [];
        setBatches(Array.isArray(rows) ? rows : []);
      })
      .catch(() => setBatches([]));
  }, [modal.type, retail]);

  const runIdempotent = async (action, orderId, payload, submit) => {
    const fingerprint = JSON.stringify([action, orderId, payload]);
    let key = idempotencyKeysRef.current.get(fingerprint);
    if (!key) {
      key = createSecureIdempotencyKey();
      idempotencyKeysRef.current.set(fingerprint, key);
    }
    try {
      const result = await submit(key);
      idempotencyKeysRef.current.delete(fingerprint);
      return result;
    } catch (error) {
      if (Number.isFinite(error.status) && error.status >= 400 && error.status < 500) {
        idempotencyKeysRef.current.delete(fingerprint);
      }
      throw error;
    }
  };

  const updateOrderLine = (index, key, value) => setOrderForm((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item),
  }));

  const updateOrderProduct = (index, productId) => {
    const product = products.find((item) => String(item.id ?? item.productId) === String(productId));
    const quantityUnit = product?.purchaseUnit || product?.purchase_unit || '';
    setOrderForm((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index
        ? { ...item, productId, ...(retail ? { quantityUnit } : {}) }
        : item),
    }));
  };

  const getReceiptRemainingQuantity = (orderItemId, excludedIndex = -1) => {
    const orderItem = modal.order?.items?.find((item) => String(item.id) === String(orderItemId));
    if (!orderItem) return 0;
    const alreadyEntered = receiptForm.items.reduce((total, item, index) => {
      if (index === excludedIndex || String(item.purchaseOrderItemId) !== String(orderItemId)) return total;
      const quantity = Number(item.quantity || 0);
      return total + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
    }, 0);
    return Math.max(0, Number(orderItem.orderedQuantity) - Number(orderItem.receivedQuantity || 0) - alreadyEntered);
  };

  const submitMedicine = async (event) => {
    event.preventDefault();
    if (!canAddProduct || medicineSaving) return;

    const name = medicineForm.name.trim();
    const price = Number(medicineForm.price);
    const mrp = Number(medicineForm.mrp);
    const unitsPerPurchaseUnit = Number(medicineForm.unitsPerPurchaseUnit);
    const sku = medicineForm.sku.trim() || `SKU-${Date.now()}`;
    if (!name || name.length > 150 || !Number.isFinite(price) || price <= 0
      || !Number.isFinite(mrp) || mrp <= 0
      || !medicineForm.inventoryUnit.trim() || !medicineForm.purchaseUnit.trim()
      || !Number.isSafeInteger(unitsPerPurchaseUnit) || unitsPerPurchaseUnit <= 0) {
      setMedicineError('Enter the medicine name, valid prices, stock and supplier units, and how many stock units are in one supplier unit.');
      return;
    }

    setMedicineSaving(true);
    setMedicineError('');
    let medicineCreated = false;
    try {
      const response = await apiFetch(API_ENDPOINTS.products, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        omitTenantId: retail,
        body: JSON.stringify({
          name,
          category: medicineForm.category.trim() || (retail ? 'General' : 'Medicine'),
          hsnSac: medicineForm.hsnSac.trim(),
          ...(retail ? { sku } : {}),
          price,
          mrp,
          quantity: 0,
          minStock: 0,
          inventoryUnit: medicineForm.inventoryUnit.trim(),
          purchaseUnit: medicineForm.purchaseUnit.trim(),
          unitsPerPurchaseUnit,
        }),
      });
      const created = await readJson(response, retail ? 'Product creation' : 'Medicine creation');
      medicineCreated = true;
      let createdProduct = created?.product ?? created;
      let createdProductId = createdProduct?.id ?? createdProduct?.productId;
      if (createdProductId === undefined || createdProductId === null || createdProductId === '') {
        const searchPayload = retail
          ? await searchRetailProducts(name)
          : await readJson(await apiFetch(API_ENDPOINTS.productsPage(0, 25, name)), 'Product refresh');
        const refreshedProducts = retail ? getRetailPage(searchPayload).content : getRows(searchPayload);
        createdProduct = refreshedProducts.find((item) => (
          String(item.name || item.productName || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase()
        ));
        createdProductId = createdProduct?.id ?? createdProduct?.productId;
      }
      if (createdProductId === undefined || createdProductId === null || createdProductId === '') {
        throw new Error('The catalog did not return the saved product ID.');
      }

      const product = {
        ...createdProduct,
        id: createdProductId,
        name: createdProduct.name || name,
        category: createdProduct.category || medicineForm.category.trim() || (retail ? 'General' : 'Medicine'),
        ...(retail ? { sku: createdProduct.sku || sku } : {}),
        inventoryUnit: createdProduct.inventoryUnit || medicineForm.inventoryUnit.trim(),
        purchaseUnit: createdProduct.purchaseUnit || medicineForm.purchaseUnit.trim(),
        unitsPerPurchaseUnit: createdProduct.unitsPerPurchaseUnit ?? unitsPerPurchaseUnit,
      };
      setProducts((current) => [
        ...current.filter((item) => String(item.id ?? item.productId) !== String(createdProductId)),
        product,
      ]);
      setOrderForm((current) => {
        const emptyLineIndex = current.items.findIndex((item) => !item.productId);
        if (emptyLineIndex < 0) {
          return {
            ...current,
            items: [...current.items, {
              productId: String(createdProductId),
              quantity: '',
              unitCost: '',
              taxRate: '0',
              ...(retail ? { quantityUnit: product.purchaseUnit || product.purchase_unit || '' } : {}),
            }],
          };
        }
        return {
          ...current,
          items: current.items.map((item, index) => index === emptyLineIndex
            ? {
              ...item,
              productId: String(createdProductId),
              ...(retail ? { quantityUnit: product.purchaseUnit || product.purchase_unit || '' } : {}),
            }
            : item),
        };
      });
      setMedicineModalOpen(false);
      setMedicineForm({
        name: '', category: retail ? 'General' : 'Medicine', hsnSac: '', sku: '', inventoryUnit: 'unit', purchaseUnit: 'unit',
        unitsPerPurchaseUnit: '1', price: '', mrp: '',
      });
    } catch (createError) {
      setMedicineError(medicineCreated
        ? `${retail ? 'Product' : 'Medicine'} was created but could not be added to this order. ${createError.message} Search the catalog before trying to create it again.`
        : createError.message || `${retail ? 'Product' : 'Medicine'} could not be created.`);
    } finally {
      setMedicineSaving(false);
    }
  };

  const submitSupplier = (event) => {
    event.preventDefault();
    const openingBalance = Number(supplierForm.openingBalance || 0);
    if (retail && (!Number.isFinite(openingBalance) || openingBalance < 0)) return;
    if (retail && openingBalance > 0 && !supplierForm.openingBalanceDate) return;
    const supplier = {
      name: supplierForm.name,
      contactName: supplierForm.contactName || null,
      phone: supplierForm.phone || null,
      email: supplierForm.email || null,
      gstin: supplierForm.gstin || null,
      address: supplierForm.address || null,
      active: supplierForm.active,
    };
    if (retail && openingBalance > 0) {
      supplier.openingBalance = openingBalance;
      supplier.openingBalanceType = supplierForm.openingBalanceType;
      supplier.openingBalanceDate = supplierForm.openingBalanceDate;
    }
    runMutation(() => procurementService.saveSupplier(supplier), 'Supplier saved.');
  };

  const submitOrder = (event) => {
    event.preventDefault();
    runMutation(() => procurementService.createPurchaseOrder({
      supplierId: Number(orderForm.supplierId),
      purchaseOrderNumber: orderForm.purchaseOrderNumber,
      notes: orderForm.notes || null,
      items: orderForm.items.map((item) => {
        const product = products.find((row) => String(row.id ?? row.productId) === String(item.productId)) || {};
        return retail
          ? buildRetailPurchaseOrderLine({
            ...item,
            quantityUnit: item.quantityUnit || product.purchaseUnit || product.purchase_unit || '',
          })
          : buildPurchaseOrderLinePayload(item, product);
      }),
    }), retail
      ? (result) => result?.purchaseOrderNumber
        ? `Purchase order ${result.purchaseOrderNumber} created.`
        : 'Purchase order created.'
      : 'Purchase order created.');
  };

  const submitReceipt = (event) => {
    event.preventDefault();
    const payload = {
      supplierDeliveryReference: receiptForm.supplierDeliveryReference || null,
      items: receiptForm.items.map((item) => ({
        purchaseOrderItemId: Number(item.purchaseOrderItemId),
        ...(!retail ? { batchNumber: item.batchNumber, expiryDate: item.expiryDate } : {}),
        quantity: Number(item.quantity),
      })),
    };
    runMutation(() => runIdempotent(
      'receipt',
      modal.order.id,
      payload,
      (key) => procurementService.receiptPurchaseOrder(modal.order.id, payload, key),
    ), 'Delivery received and GRN created.');
  };

  const submitInvoice = (event) => {
    event.preventDefault();
    if (retail && (supplierInvoiceNumberLoading || supplierInvoiceNumberError || !invoiceForm.invoiceNumber)) return;
    const invoiceAmount = invoiceForm.invoiceAmount;
    runMutation(() => procurementService.invoicePurchaseOrder(modal.order.id, {
      invoiceNumber: invoiceForm.invoiceNumber,
      invoiceDate: invoiceForm.invoiceDate,
      dueDate: invoiceForm.dueDate || null,
      ...(retail && !invoiceAmount ? {} : { invoiceAmount: Number(invoiceAmount) }),
    }), 'Supplier invoice recorded.');
  };

  const submitPayment = (event) => {
    event.preventDefault();
    const payload = {
      amount: Number(paymentForm.amount),
      method: paymentForm.method,
      referenceNumber: paymentForm.referenceNumber || null,
    };
    runMutation(() => runIdempotent(
      'payment',
      modal.order.id,
      payload,
      (key) => procurementService.paymentPurchaseOrder(modal.order.id, payload, key),
    ), 'Supplier payment recorded.');
  };

  const submitReturn = (event) => {
    event.preventDefault();
    const payload = {
      creditNoteNumber: returnForm.creditNoteNumber,
      reason: returnForm.reason,
      items: returnForm.items.map((item) => ({
        purchaseOrderItemId: Number(item.purchaseOrderItemId),
        ...(!retail ? { batchId: Number(item.batchId) } : {}),
        quantity: Number(item.quantity),
      })),
    };
    runMutation(() => runIdempotent(
      'return',
      modal.order.id,
      payload,
      (key) => procurementService.returnPurchaseOrder(modal.order.id, payload, key),
    ), 'Supplier return recorded.');
  };

  if (modal.type === 'supplier') return (
    <Modal title="New supplier" onClose={onClose}>
      <form onSubmit={submitSupplier}>
        <div className="procurement-form-grid">
          <div className="procurement-field full"><label>Name</label><input required maxLength={160} value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} /></div>
          <div className="procurement-field"><label>Contact name</label><input maxLength={120} value={supplierForm.contactName} onChange={(e) => setSupplierForm({ ...supplierForm, contactName: e.target.value })} /></div>
          <div className="procurement-field"><label>Phone</label><input maxLength={32} value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} /></div>
          <div className="procurement-field"><label>Email</label><input type="email" maxLength={255} value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} /></div>
          <div className="procurement-field"><label>GSTIN</label><input maxLength={15} value={supplierForm.gstin} onChange={(e) => setSupplierForm({ ...supplierForm, gstin: e.target.value.toUpperCase() })} /></div>
          <div className="procurement-field full"><label>Address</label><textarea maxLength={500} value={supplierForm.address} onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })} /></div>
          {retail && (
            <>
              <div className="procurement-field"><label>Opening balance (optional)</label><input type="number" min="0" step="0.01" value={supplierForm.openingBalance} onChange={(e) => setSupplierForm({ ...supplierForm, openingBalance: e.target.value })} /></div>
              <div className="procurement-field"><label>Balance type</label><select value={supplierForm.openingBalanceType} onChange={(e) => setSupplierForm({ ...supplierForm, openingBalanceType: e.target.value })}><option value="PAYABLE">Payable (we owe supplier)</option><option value="CREDIT">Supplier credit</option></select></div>
              {Number(supplierForm.openingBalance) > 0 && <div className="procurement-field"><label>Opening balance date</label><input type="date" required value={supplierForm.openingBalanceDate} onChange={(e) => setSupplierForm({ ...supplierForm, openingBalanceDate: e.target.value })} /></div>}
              <p className="procurement-notice full">Opening balances are recorded once and cannot be edited later.</p>
            </>
          )}
        </div>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving}>Save supplier</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'order') return (
    <Modal title="New purchase order" onClose={onClose}>
      <form onSubmit={submitOrder}>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Supplier</label><select required value={orderForm.supplierId} onChange={(e) => setOrderForm({ ...orderForm, supplierId: e.target.value })}><option value="">Select supplier</option>{suppliers.filter((supplier) => supplier.active !== false).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></div>
          <div className="procurement-field">
            <label>PO number (server-generated)</label>
            <input required maxLength={11} value={orderForm.purchaseOrderNumber} readOnly />
            {purchaseOrderNumberLoading && <small role="status">Getting PO number…</small>}
            {purchaseOrderNumberError && <small className="procurement-error" role="alert">{purchaseOrderNumberError}</small>}
          </div>
          <div className="procurement-field full"><label>Notes</label><textarea maxLength={500} value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} /></div>
        </div>
        <h3>Order lines</h3>
        <div className="procurement-lines">
          {retail && (
            <div className="procurement-field full">
              <label htmlFor="retail-product-search">Search products</label>
              <input
                id="retail-product-search"
                value={productSearch}
                onChange={(event) => setProductSearch(event.target.value)}
                placeholder="Search by product name or SKU"
                autoComplete="off"
              />
            </div>
          )}
          {orderForm.items.map((line, index) => (
            <div className="procurement-line" key={index}>
              <div className="procurement-field"><label>Product</label><select required value={line.productId} onChange={(e) => updateOrderProduct(index, e.target.value)}><option value="">{productsLoading ? 'Loading products…' : productsError ? 'Products unavailable' : products.length ? 'Select product' : 'No products found'}</option>{products.map((product) => <option key={product.id ?? product.productId} value={product.id ?? product.productId}>{product.name || product.productName}{retail && product.sku ? ` · ${product.sku}` : ''}</option>)}</select>{productsError && <small className="procurement-error" role="alert">{productsError}</small>}</div>
              {(() => {
                const product = products.find((item) => String(item.id ?? item.productId) === String(line.productId));
                const units = getProductUnitConfiguration(product || {});
                const conversion = units.unitsPerPurchaseUnit === 1
                  ? ''
                  : `1 ${units.purchaseUnit} = ${formatQuantityWithUnit(units.unitsPerPurchaseUnit, units.inventoryUnit)}`;
                return (
                  <>
                    <div className="procurement-field"><label>Order quantity ({units.purchaseUnit})</label><input required min="1" step="1" type="number" value={line.quantity} onChange={(e) => updateOrderLine(index, 'quantity', e.target.value)} />{conversion && <small>{conversion}</small>}</div>
                    <div className="procurement-field"><label>Unit cost per {units.purchaseUnit}</label><input required min="0" step="0.01" type="number" value={line.unitCost} onChange={(e) => updateOrderLine(index, 'unitCost', e.target.value)} /></div>
                  </>
                );
              })()}
              <button type="button" aria-label="Remove line" onClick={() => setOrderForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}>×</button>
              <div className="procurement-field"><label>Tax %</label><input min="0" max="100" step="0.01" type="number" value={line.taxRate} onChange={(e) => updateOrderLine(index, 'taxRate', e.target.value)} /></div>
            </div>
          ))}
        </div>
        <button className="procurement-button" type="button" style={{ marginTop: 10 }} onClick={() => setOrderForm((current) => ({ ...current, items: [...current.items, { productId: '', quantity: '', unitCost: '', taxRate: '0' }] }))}>Add line</button>
        {canAddProduct && (
          <button
            className="procurement-button"
            type="button"
            style={{ marginTop: 10, marginLeft: 8 }}
            onClick={() => {
              setMedicineError('');
              setMedicineModalOpen(true);
            }}
          >
            {retail ? '+ Add product' : '+ Add medicine'}
          </button>
        )}
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving || orderForm.items.length === 0 || (retail && (purchaseOrderNumberLoading || purchaseOrderNumberError || !orderForm.purchaseOrderNumber))}>Create order</button></div>
      </form>
      {medicineModalOpen && (
        <Modal title={retail ? 'Add product' : 'Add medicine'} onClose={() => {
          if (!medicineSaving) setMedicineModalOpen(false);
        }}>
          <form onSubmit={submitMedicine}>
            <p className="procurement-notice">{retail ? 'The product will be added to the catalog with zero stock and selected on this purchase order. Receiving the order adds the stock.' : 'The medicine will be added to the catalog with zero stock and selected on this purchase order. Receiving the order creates the stock batch.'}</p>
            {medicineError && <p className="procurement-error" role="alert">{medicineError}</p>}
            <div className="procurement-form-grid">
              <div className="procurement-field full"><label htmlFor="procurement-medicine-name">{retail ? 'Product name' : 'Medicine name'}</label><input id="procurement-medicine-name" required maxLength={150} value={medicineForm.name} onChange={(event) => setMedicineForm({ ...medicineForm, name: event.target.value })} /></div>
              <div className="procurement-field"><label htmlFor="procurement-medicine-category">Category</label><input id="procurement-medicine-category" maxLength={80} value={medicineForm.category} onChange={(event) => setMedicineForm({ ...medicineForm, category: event.target.value })} /></div>
              <div className="procurement-field"><label htmlFor="procurement-medicine-code">HSN / SAC or product code</label><input id="procurement-medicine-code" maxLength={80} value={medicineForm.hsnSac} onChange={(event) => setMedicineForm({ ...medicineForm, hsnSac: event.target.value })} /></div>
              {retail && <div className="procurement-field"><label htmlFor="procurement-product-sku">SKU</label><input id="procurement-product-sku" maxLength={80} value={medicineForm.sku} onChange={(event) => setMedicineForm({ ...medicineForm, sku: event.target.value })} /></div>}
              <div className="procurement-field"><label htmlFor="procurement-medicine-inventory-unit">Unit you stock and sell</label><input id="procurement-medicine-inventory-unit" required maxLength={40} placeholder="e.g., tablet, bottle, piece" value={medicineForm.inventoryUnit} onChange={(event) => setMedicineForm({ ...medicineForm, inventoryUnit: event.target.value })} /></div>
              <div className="procurement-field"><label htmlFor="procurement-medicine-purchase-unit">Unit on supplier invoice (e.g., strip, box, carton)</label><input id="procurement-medicine-purchase-unit" required maxLength={40} placeholder="e.g., strip, box, carton" value={medicineForm.purchaseUnit} onChange={(event) => setMedicineForm({ ...medicineForm, purchaseUnit: event.target.value })} /></div>
              <div className="procurement-field"><label htmlFor="procurement-medicine-unit-conversion">Stock units per supplier unit (e.g., tablets per strip)</label><input id="procurement-medicine-unit-conversion" required type="number" min="1" step="1" placeholder="e.g., 10" value={medicineForm.unitsPerPurchaseUnit} onChange={(event) => setMedicineForm({ ...medicineForm, unitsPerPurchaseUnit: event.target.value })} /></div>
              <p className="procurement-unit-guidance">{retail
                ? 'Stock and selling price use the stock-and-sale unit. Enter how many stock units are in one supplier pack. Use 1 when both units are the same.'
                : 'Stock, MRP, and selling price use the stock-and-sale unit. Enter how many of those units come in one supplier pack. Use 1 when both units are the same.'}</p>
              {!retail && <details className="procurement-unit-examples">
                <summary>Examples for common medical products</summary>
                <ul>
                  <li><strong>Tablets or capsules:</strong> A strip of 10 sold by tablet means stock unit tablet, supplier unit strip, conversion 10. A box of 10 strips sold by tablet means conversion 100. If selling strips, stock unit strip and conversion is strips per box.</li>
                  <li><strong>Liquid medicine:</strong> For whole bottles, use bottle as stock unit and enter bottles per carton. If tracking/selling by mL, use mL as stock unit, bottle as supplier unit, enter bottle volume, and set prices per mL.</li>
                  <li><strong>Injections:</strong> For whole vials or ampoules, use vial/ampoule as stock unit, box as supplier unit, and enter the count per box.</li>
                  <li><strong>Creams or ointments:</strong> For whole tubes, use tube as stock unit and enter tubes per box. For dispensing by gram, use g as stock unit and enter grams per tube; prices must be per gram.</li>
                  <li><strong>Medical supplies:</strong> Use piece or pair for items sold individually and enter the count in a box/carton. For a sealed pack sold whole, use pack as the stock unit and conversion 1 if bought by the pack.</li>
                </ul>
              </details>}
              <div className="procurement-field"><label htmlFor="procurement-medicine-price">Selling price per {medicineForm.inventoryUnit || 'unit'} (₹)</label><input id="procurement-medicine-price" required type="number" min="0.01" step="0.01" value={medicineForm.price} onChange={(event) => setMedicineForm({ ...medicineForm, price: event.target.value })} /></div>
              <div className="procurement-field"><label htmlFor="procurement-medicine-mrp">MRP per {medicineForm.inventoryUnit || 'unit'} (₹)</label><input id="procurement-medicine-mrp" required type="number" min="0.01" step="0.01" value={medicineForm.mrp} onChange={(event) => setMedicineForm({ ...medicineForm, mrp: event.target.value })} /></div>
            </div>
            <div className="procurement-modal-actions">
              <button type="button" className="procurement-button" onClick={() => setMedicineModalOpen(false)} disabled={medicineSaving}>Cancel</button>
              <button type="submit" className="procurement-button primary" disabled={medicineSaving}>{medicineSaving ? 'Saving…' : 'Save and add to order'}</button>
            </div>
          </form>
        </Modal>
      )}
    </Modal>
  );

  if (modal.type === 'receipt') return (
    <Modal title="Receive delivery" onClose={onClose}>
      <form onSubmit={submitReceipt}>
        <div className="procurement-form-grid">
          <div className="procurement-field full"><label>Supplier delivery reference</label><input maxLength={200} value={receiptForm.supplierDeliveryReference} onChange={(e) => setReceiptForm({ ...receiptForm, supplierDeliveryReference: e.target.value })} /></div>
        </div>
        <h3>{retail ? 'Receipt quantities' : 'Physical lots'}</h3>
        {retail && <p className="procurement-notice">Enter quantity in the saved purchase-order unit. The backend converts to inventory stock; do not convert it again.</p>}
        <div className="procurement-lines">
          {receiptForm.items.map((line, index) => (
            <div className="procurement-line receipt" key={index}>
              <div className="procurement-field"><label>Order item</label><select required value={line.purchaseOrderItemId} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, purchaseOrderItemId: e.target.value, quantity: '' } : item) }))}>{modal.order.items?.map((item) => {
                const remaining = getReceiptRemainingQuantity(item.id, index);
                return <option key={item.id} value={item.id} disabled={remaining <= 0}>{item.productName} ({formatQuantityWithUnit(remaining, item.orderedUnit || 'unit')} remaining)</option>;
              })}</select></div>
              {!retail && <div className="procurement-field"><label>Batch number</label><input required maxLength={100} value={line.batchNumber} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, batchNumber: e.target.value } : item) }))} /></div>}
              {!retail && <div className="procurement-field"><label>Expiry date</label><input required type="date" min={new Date().toISOString().slice(0, 10)} value={line.expiryDate} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, expiryDate: e.target.value } : item) }))} /></div>}
              {(() => {
                const orderItem = modal.order.items?.find((item) => String(item.id) === String(line.purchaseOrderItemId));
                const orderUnit = orderItem?.orderedUnit || 'unit';
                const conversion = orderItem?.unitsPerOrderUnit > 1 && orderItem.inventoryUnit
                  ? `1 ${orderUnit} = ${formatQuantityWithUnit(orderItem.unitsPerOrderUnit, orderItem.inventoryUnit)}`
                  : '';
                return (
                  <div className="procurement-field">
                    <label>Received quantity ({orderUnit})</label>
                    <input required min="1" max={getReceiptRemainingQuantity(line.purchaseOrderItemId, index)} step="1" type="number" value={line.quantity} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item) }))} />
                    {conversion && <small>{conversion}</small>}
                  </div>
                );
              })()}
              <button type="button" onClick={() => setReceiptForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="procurement-button" style={{ marginTop: 10 }} disabled={!modal.order.items?.some((item) => getReceiptRemainingQuantity(item.id) > 0)} onClick={() => setReceiptForm((current) => ({ ...current, items: [...current.items, { purchaseOrderItemId: modal.order.items?.find((item) => getReceiptRemainingQuantity(item.id) > 0)?.id || '', batchNumber: '', expiryDate: '', quantity: '' }] }))}>{retail ? 'Add item' : 'Add lot'}</button>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving || receiptForm.items.length === 0}>Confirm receipt</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'invoice') return (
    <Modal title="Record supplier invoice" onClose={onClose}>
      <form onSubmit={submitInvoice}>
        <div className="procurement-form-grid">
          <div className="procurement-field">
            <label>Internal invoice reference (auto-generated)</label>
            <input required maxLength={120} value={invoiceForm.invoiceNumber} readOnly />
            {supplierInvoiceNumberLoading && <small role="status">Getting invoice reference…</small>}
            {supplierInvoiceNumberError && <small className="procurement-error" role="alert">{supplierInvoiceNumberError}</small>}
          </div>
          <div className="procurement-field">
            <label>Invoice amount</label>
            <input required={!retail} min="0.01" step="0.01" type="number" value={invoiceForm.invoiceAmount} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceAmount: e.target.value })} />
            {retail && <small>Prefilled from received items. Clear it to let the server calculate the amount.</small>}
          </div>
          <div className="procurement-field"><label>Invoice date</label><input required type="date" value={invoiceForm.invoiceDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceDate: e.target.value })} /></div>
          <div className="procurement-field"><label>Due date</label><input type="date" min={invoiceForm.invoiceDate} value={invoiceForm.dueDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDate: e.target.value })} /></div>
        </div>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving || (retail && (supplierInvoiceNumberLoading || supplierInvoiceNumberError || !invoiceForm.invoiceNumber))}>Record invoice</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'payment') return (
    <Modal title="Record supplier payment" onClose={onClose}>
      <form onSubmit={submitPayment}>
        <p>PO number: <strong>{modal.order.purchaseOrderNumber || '—'}</strong></p>
        <p>Internal invoice reference: <strong>{modal.order.supplierInvoiceNumber || '—'}</strong></p>
        <p>Outstanding: <strong>{formatMoney(modal.order.payable?.outstandingAmount)}; supplier credit: {formatMoney(modal.order.payable?.supplierCredit)}</strong></p>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Amount</label><input required min="0.01" max={modal.order.payable?.outstandingAmount} step="0.01" type="number" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} /></div>
          <div className="procurement-field"><label>Method</label><select value={paymentForm.method} onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value })}>{['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER'].map((method) => <option key={method} value={method}>{method}</option>)}</select></div>
          <div className="procurement-field full"><label>Reference number</label><input maxLength={255} value={paymentForm.referenceNumber} onChange={(e) => setPaymentForm({ ...paymentForm, referenceNumber: e.target.value })} /></div>
        </div>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving}>Confirm payment</button></div>
      </form>
    </Modal>
  );

  const returnOrderItem = modal.order?.items?.find(
    (item) => String(item.id) === String(returnForm.items[0].purchaseOrderItemId),
  );
  const selectedReturnBatch = batches.find((batch) => String(batch.id) === String(returnForm.items[0].batchId));
  const returnQuantityUnit = retail
    ? returnOrderItem?.inventoryUnit || 'unit'
    : getInventoryUnit(selectedReturnBatch);
  const returnableQuantity = retail
    ? Math.max(0, Number(returnOrderItem?.receivedInventoryQuantity || 0) - Number(returnOrderItem?.returnedQuantity || 0))
    : Number(selectedReturnBatch?.availableQuantity || 0);

  if (modal.type === 'return') return (
    <Modal title="Return stock to supplier" onClose={onClose}>
      <form onSubmit={submitReturn}>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Credit-note number</label><input required maxLength={120} value={returnForm.creditNoteNumber} onChange={(e) => setReturnForm({ ...returnForm, creditNoteNumber: e.target.value })} /></div>
          <div className="procurement-field full"><label>Reason</label><textarea required maxLength={500} value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} /></div>
          <div className="procurement-field"><label>Purchase-order item</label><select required value={returnForm.items[0].purchaseOrderItemId} onChange={(e) => setReturnForm((current) => ({ ...current, items: [{ ...current.items[0], purchaseOrderItemId: e.target.value, batchId: '' }] }))}><option value="">Select item</option>{modal.order.items?.filter((item) => !retail || Number(item.receivedInventoryQuantity || 0) > Number(item.returnedQuantity || 0)).map((item) => <option key={item.id} value={item.id}>{item.productName}</option>)}</select></div>
          {!retail && (
            <div className="procurement-field">
              <label>Received batch</label>
              <select
                required
                value={returnForm.items[0].batchId}
                onChange={(e) => setReturnForm((current) => ({ ...current, items: [{ ...current.items[0], batchId: e.target.value }] }))}
              >
                <option value="">Select batch</option>
                {(modal.order.receipts || []).flatMap((receipt) => receipt.items || []).filter((receiptItem) => (
                  !returnForm.items[0].purchaseOrderItemId
                  || String(
                    modal.order.items?.find((item) => String(item.id) === String(returnForm.items[0].purchaseOrderItemId))?.productId
                  ) === String(receiptItem.productId)
                )).map((receiptItem) => {
                  const batch = batches.find((candidate) => String(candidate.id) === String(receiptItem.batchId));
                  return (
                    <option key={`${receiptItem.batchId}-${receiptItem.purchaseOrderItemId}`} value={receiptItem.batchId}>
                      {receiptItem.batchNumber || batch?.batchNumber || `Batch ${receiptItem.batchId}`}
                      {batch?.availableQuantity !== undefined ? ` · ${formatQuantityWithUnit(batch.availableQuantity, getInventoryUnit(batch))} on hand` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          <div className="procurement-field">
            <label>Return quantity ({returnQuantityUnit})</label>
            <input required type="number" min="1" max={returnableQuantity || undefined} step="1" value={returnForm.items[0].quantity} onChange={(e) => setReturnForm((current) => ({ ...current, items: [{ ...current.items[0], quantity: e.target.value }] }))} />
            {retail && <small>Maximum for this PO item: {formatQuantityWithUnit(returnableQuantity, returnQuantityUnit)}. Final available stock is checked by the server.</small>}
          </div>
        </div>
        <p className="procurement-notice">The backend checks current stock and calculates the supplier credit from the saved order cost and tax.</p>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving}>Confirm supplier return</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'cancel') return (
    <Modal title="Cancel purchase order" onClose={onClose}>
      <p>Cancel <strong>{modal.order.purchaseOrderNumber}</strong>? This is allowed only before receipt, invoice, or payment.</p>
      <div className="procurement-modal-actions">
        <button type="button" className="procurement-button" onClick={onClose}>Keep order</button>
        <button type="button" className="procurement-button danger" disabled={saving} onClick={() => runMutation(() => cancelPurchaseOrder(modal.order.id), 'Purchase order cancelled.')}>Cancel order</button>
      </div>
    </Modal>
  );

  return null;
};

export default PharmacyProcurementPage;
