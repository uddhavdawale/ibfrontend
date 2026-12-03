import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { canWritePharmacyProcurement, getCurrentUserRole } from '../../Security/storeRoles';
import createSecureIdempotencyKey from '../../utils/createSecureIdempotencyKey';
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
import './PharmacyProcurementPage.css';

const PAGE_SIZE = 50;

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
  const candidates = [payload?.content, payload?.page?.content, payload?.data?.content, payload?.items, payload?.data?.items];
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

const readJson = async (response) => {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || `Request failed (${response.status})`);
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

const PharmacyProcurementPage = () => {
  const navigate = useNavigate();
  const canWrite = canWritePharmacyProcurement(getCurrentUserRole());
  const [suppliers, setSuppliers] = useState([]);
  const [supplierPage, setSupplierPage] = useState(0);
  const [supplierTotalPages, setSupplierTotalPages] = useState(0);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [payables, setPayables] = useState(null);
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
  const savingRef = useRef(false);

  const refreshSupplierList = useCallback(async (page = 0) => {
    try {
      const payload = await listSuppliers(page, PAGE_SIZE);
      setSuppliers(getRows(payload));
      const info = getPageInfo(payload);
      setSupplierPage(info.number);
      setSupplierTotalPages(info.totalPages);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  const refreshOrders = useCallback(async (page = 0, supplierId = selectedSupplierId) => {
    setLoading(true);
    setError('');
    try {
      const payload = await listPurchaseOrders(page, PAGE_SIZE, supplierId);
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
  }, [selectedSupplierId]);

  const refreshOrderDetail = useCallback(async (orderId) => {
    if (!orderId) return;
    try {
      setOrder(await getPurchaseOrder(orderId));
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  const refreshPayables = useCallback(async (supplierId) => {
    if (!supplierId) {
      setPayables(null);
      return;
    }
    try {
      setPayables(await getSupplierPayables(supplierId));
    } catch (loadError) {
      setPayables(null);
      setError(loadError.message);
    }
  }, []);

  useEffect(() => { refreshSupplierList(); refreshOrders(0, ''); }, []); // Initial load.
  useEffect(() => {
    refreshOrders(0, selectedSupplierId);
    refreshPayables(selectedSupplierId);
  }, [selectedSupplierId, refreshOrders, refreshPayables]);
  useEffect(() => { refreshOrderDetail(selectedOrderId); }, [selectedOrderId, refreshOrderDetail]);

  const runMutation = async (action, successMessage) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      await action();
      setNotice(successMessage);
      await refreshSupplierList(supplierPage);
      await refreshOrders(orderPage, selectedSupplierId);
      if (selectedOrderId) await refreshOrderDetail(selectedOrderId);
      if (selectedSupplierId) await refreshPayables(selectedSupplierId);
      setModal(null);
    } catch (mutationError) {
      setError(mutationError.message);
      if (selectedOrderId) await refreshOrderDetail(selectedOrderId);
      if (selectedSupplierId) await refreshPayables(selectedSupplierId);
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
            <span className="procurement-kicker">MEDICAL &amp; PHARMA WORKSPACE</span>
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
                <div className="procurement-table-wrap">
                  <table className="procurement-table">
                    <thead><tr><th>Item</th><th>Ordered</th><th>Received</th><th>Returned</th></tr></thead>
                    <tbody>{order.items?.map((item) => <tr key={item.id}><td>{item.productName}</td><td>{item.orderedQuantity}</td><td>{item.receivedQuantity}</td><td>{item.returnedQuantity}</td></tr>)}</tbody>
                  </table>
                </div>
                <div className="procurement-payable">
                  <div><span>Invoice</span><strong>{formatMoney(order.payable?.invoiceAmount)}</strong></div>
                  <div><span>Paid</span><strong>{formatMoney(order.payable?.paidAmount)}</strong></div>
                  <div><span>Credit</span><strong>{formatMoney(order.payable?.creditAmount)}</strong></div>
                  <div><span>Outstanding</span><strong>{formatMoney(order.payable?.outstandingAmount)}</strong></div>
                </div>
                {canWrite && (
                  <div className="procurement-actions procurement-order-actions">
                    {['ORDERED', 'PARTIALLY_RECEIVED'].includes(order.status) && <button className="procurement-button primary" type="button" onClick={() => setModal({ type: 'receipt', order })}>Receive</button>}
                    {Number(order.items?.reduce((sum, item) => sum + Number(item.receivedQuantity || 0), 0)) > 0 && !order.supplierInvoiceNumber && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'invoice', order })}>Supplier invoice</button>}
                    {order.supplierInvoiceNumber && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'payment', order })}>Payment</button>}
                    {order.supplierInvoiceNumber && <button className="procurement-button" type="button" onClick={() => setModal({ type: 'return', order })}>Supplier return</button>}
                    {order.status === 'ORDERED' && <button className="procurement-button danger" type="button" onClick={() => setModal({ type: 'cancel', order })}>Cancel</button>}
                  </div>
                )}
                {(order.receipts?.length > 0 || order.payments?.length > 0 || order.returns?.length > 0) && (
                  <div className="procurement-history">
                    {order.receipts?.length > 0 && <h3>GRN history</h3>}
                    {order.receipts?.map((receipt) => <p key={receipt.id}><strong>{receipt.grnNumber}</strong> · {formatDate(receipt.receivedAt)} · {receipt.items?.length || 0} lines</p>)}
                    {order.payments?.length > 0 && <h3>Payments</h3>}
                    {order.payments?.map((payment) => <p key={payment.id}>{payment.method} · {formatMoney(payment.amount)} · {formatDate(payment.paidAt)}</p>)}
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
                  <div><span>Invoice</span><strong>{formatMoney(payables.invoiceAmount)}</strong></div>
                  <div><span>Paid</span><strong>{formatMoney(payables.paidAmount)}</strong></div>
                  <div><span>Credit</span><strong>{formatMoney(payables.creditAmount)}</strong></div>
                  <div><span>Outstanding</span><strong>{formatMoney(payables.outstandingAmount)}</strong></div>
                </div>
              </>
            ) : <div className="procurement-empty">Select an order or supplier to review details.</div>}
          </div>
        </aside>
      </div>

      {modal && <ProcurementModal modal={modal} suppliers={suppliers} selectedSupplierId={selectedSupplierId} saving={saving} onClose={() => setModal(null)} runMutation={runMutation} />}
    </div>
  );
};

const ProcurementModal = ({ modal, suppliers, selectedSupplierId, saving, onClose, runMutation }) => {
  const [supplierForm, setSupplierForm] = useState({ name: '', contactName: '', phone: '', email: '', gstin: '', address: '', active: true });
  const [orderForm, setOrderForm] = useState({ supplierId: selectedSupplierId || '', purchaseOrderNumber: '', notes: '', items: [{ productId: '', quantity: '', unitCost: '', taxRate: '0' }] });
  const [products, setProducts] = useState([]);
  const [batches, setBatches] = useState([]);
  const [receiptForm, setReceiptForm] = useState({
    supplierDeliveryReference: '',
    items: (modal.order?.items || []).filter((item) => Number(item.receivedQuantity || 0) < Number(item.orderedQuantity)).slice(0, 1).map((item) => ({
      purchaseOrderItemId: item.id, batchNumber: '', expiryDate: '', quantity: '',
    })),
  });
  const [invoiceForm, setInvoiceForm] = useState({ invoiceNumber: '', invoiceDate: new Date().toISOString().slice(0, 10), dueDate: '', invoiceAmount: '' });
  const [paymentForm, setPaymentForm] = useState({ amount: '', method: 'BANK_TRANSFER', referenceNumber: '' });
  const [returnForm, setReturnForm] = useState({ creditNoteNumber: '', reason: '', items: [{ purchaseOrderItemId: '', batchId: '', quantity: '' }] });

  useEffect(() => {
    if (modal.type !== 'order') return;
    apiFetch(API_ENDPOINTS.productsWithSize(100)).then(async (response) => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return;
      const rows = payload?.content || payload?.items || payload?.data?.content || payload?.data || [];
      setProducts(Array.isArray(rows) ? rows : []);
    }).catch(() => setProducts([]));
  }, [modal.type]);

  useEffect(() => {
    if (modal.type !== 'return') return;
    apiFetch(API_ENDPOINTS.pharmacyInventoryBatchesPage(0, 100, { includeEmpty: true }))
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) return;
        const rows = payload?.content || payload?.page?.content || payload?.data?.content || payload?.data || [];
        setBatches(Array.isArray(rows) ? rows : []);
      })
      .catch(() => setBatches([]));
  }, [modal.type]);

  const updateOrderLine = (index, key, value) => setOrderForm((current) => ({
    ...current,
    items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item),
  }));

  const submitSupplier = (event) => {
    event.preventDefault();
    runMutation(() => saveSupplier({
      name: supplierForm.name,
      contactName: supplierForm.contactName || null,
      phone: supplierForm.phone || null,
      email: supplierForm.email || null,
      gstin: supplierForm.gstin || null,
      address: supplierForm.address || null,
      active: supplierForm.active,
    }), 'Supplier saved.');
  };

  const submitOrder = (event) => {
    event.preventDefault();
    runMutation(() => createPurchaseOrder({
      supplierId: Number(orderForm.supplierId),
      purchaseOrderNumber: orderForm.purchaseOrderNumber,
      notes: orderForm.notes || null,
      items: orderForm.items.map((item) => ({
        productId: Number(item.productId),
        quantity: Number(item.quantity),
        unitCost: Number(item.unitCost),
        taxRate: item.taxRate === '' ? 0 : Number(item.taxRate),
      })),
    }), 'Purchase order created.');
  };

  const submitReceipt = (event) => {
    event.preventDefault();
    runMutation(() => receiptPurchaseOrder(modal.order.id, {
      supplierDeliveryReference: receiptForm.supplierDeliveryReference || null,
      items: receiptForm.items.map((item) => ({
        purchaseOrderItemId: Number(item.purchaseOrderItemId),
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        quantity: Number(item.quantity),
      })),
    }, createSecureIdempotencyKey()), 'Delivery received and GRN created.');
  };

  const submitInvoice = (event) => {
    event.preventDefault();
    runMutation(() => invoicePurchaseOrder(modal.order.id, {
      invoiceNumber: invoiceForm.invoiceNumber,
      invoiceDate: invoiceForm.invoiceDate,
      dueDate: invoiceForm.dueDate || null,
      invoiceAmount: Number(invoiceForm.invoiceAmount),
    }), 'Supplier invoice recorded.');
  };

  const submitPayment = (event) => {
    event.preventDefault();
    runMutation(() => paymentPurchaseOrder(modal.order.id, {
      amount: Number(paymentForm.amount),
      method: paymentForm.method,
      referenceNumber: paymentForm.referenceNumber || null,
    }, createSecureIdempotencyKey()), 'Supplier payment recorded.');
  };

  const submitReturn = (event) => {
    event.preventDefault();
    runMutation(() => returnPurchaseOrder(modal.order.id, {
      creditNoteNumber: returnForm.creditNoteNumber,
      reason: returnForm.reason,
      items: returnForm.items.map((item) => ({
        purchaseOrderItemId: Number(item.purchaseOrderItemId),
        batchId: Number(item.batchId),
        quantity: Number(item.quantity),
      })),
    }, createSecureIdempotencyKey()), 'Supplier return recorded.');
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
          <div className="procurement-field"><label>PO number</label><input required maxLength={80} value={orderForm.purchaseOrderNumber} onChange={(e) => setOrderForm({ ...orderForm, purchaseOrderNumber: e.target.value })} /></div>
          <div className="procurement-field full"><label>Notes</label><textarea maxLength={500} value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} /></div>
        </div>
        <h3>Order lines</h3>
        <div className="procurement-lines">
          {orderForm.items.map((line, index) => (
            <div className="procurement-line" key={index}>
              <div className="procurement-field"><label>Product</label><select required value={line.productId} onChange={(e) => updateOrderLine(index, 'productId', e.target.value)}><option value="">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name || product.productName}</option>)}</select></div>
              <div className="procurement-field"><label>Quantity</label><input required min="1" step="1" type="number" value={line.quantity} onChange={(e) => updateOrderLine(index, 'quantity', e.target.value)} /></div>
              <div className="procurement-field"><label>Unit cost</label><input required min="0" step="0.01" type="number" value={line.unitCost} onChange={(e) => updateOrderLine(index, 'unitCost', e.target.value)} /></div>
              <button type="button" aria-label="Remove line" onClick={() => setOrderForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}>×</button>
              <div className="procurement-field"><label>Tax %</label><input min="0" max="100" step="0.01" type="number" value={line.taxRate} onChange={(e) => updateOrderLine(index, 'taxRate', e.target.value)} /></div>
            </div>
          ))}
        </div>
        <button className="procurement-button" type="button" style={{ marginTop: 10 }} onClick={() => setOrderForm((current) => ({ ...current, items: [...current.items, { productId: '', quantity: '', unitCost: '', taxRate: '0' }] }))}>Add line</button>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving || orderForm.items.length === 0}>Create order</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'receipt') return (
    <Modal title="Receive delivery" onClose={onClose}>
      <form onSubmit={submitReceipt}>
        <div className="procurement-form-grid">
          <div className="procurement-field full"><label>Supplier delivery reference</label><input maxLength={200} value={receiptForm.supplierDeliveryReference} onChange={(e) => setReceiptForm({ ...receiptForm, supplierDeliveryReference: e.target.value })} /></div>
        </div>
        <h3>Physical lots</h3>
        <div className="procurement-lines">
          {receiptForm.items.map((line, index) => (
            <div className="procurement-line receipt" key={index}>
              <div className="procurement-field"><label>Order item</label><select required value={line.purchaseOrderItemId} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, purchaseOrderItemId: e.target.value } : item) }))}>{modal.order.items?.map((item) => <option key={item.id} value={item.id} disabled={Number(item.receivedQuantity || 0) >= Number(item.orderedQuantity)}>{item.productName} ({Number(item.orderedQuantity) - Number(item.receivedQuantity || 0)} remaining)</option>)}</select></div>
              <div className="procurement-field"><label>Batch number</label><input required maxLength={100} value={line.batchNumber} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, batchNumber: e.target.value } : item) }))} /></div>
              <div className="procurement-field"><label>Expiry date</label><input required type="date" min={new Date().toISOString().slice(0, 10)} value={line.expiryDate} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, expiryDate: e.target.value } : item) }))} /></div>
              <div className="procurement-field"><label>Quantity</label><input required min="1" step="1" type="number" value={line.quantity} onChange={(e) => setReceiptForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item) }))} /></div>
              <button type="button" onClick={() => setReceiptForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="procurement-button" style={{ marginTop: 10 }} onClick={() => setReceiptForm((current) => ({ ...current, items: [...current.items, { purchaseOrderItemId: modal.order.items?.find((item) => Number(item.receivedQuantity || 0) < Number(item.orderedQuantity))?.id || '', batchNumber: '', expiryDate: '', quantity: '' }] }))}>Add lot</button>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving || receiptForm.items.length === 0}>Confirm receipt</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'invoice') return (
    <Modal title="Record supplier invoice" onClose={onClose}>
      <form onSubmit={submitInvoice}>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Invoice number</label><input required maxLength={120} value={invoiceForm.invoiceNumber} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceNumber: e.target.value })} /></div>
          <div className="procurement-field"><label>Invoice amount</label><input required min="0.01" step="0.01" type="number" value={invoiceForm.invoiceAmount} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceAmount: e.target.value })} /></div>
          <div className="procurement-field"><label>Invoice date</label><input required type="date" value={invoiceForm.invoiceDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceDate: e.target.value })} /></div>
          <div className="procurement-field"><label>Due date</label><input type="date" min={invoiceForm.invoiceDate} value={invoiceForm.dueDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDate: e.target.value })} /></div>
        </div>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving}>Record invoice</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'payment') return (
    <Modal title="Record supplier payment" onClose={onClose}>
      <form onSubmit={submitPayment}>
        <p>Outstanding: <strong>{formatMoney(modal.order.payable?.outstandingAmount)}; supplier credit: {formatMoney(modal.order.payable?.supplierCredit)}</strong></p>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Amount</label><input required min="0.01" step="0.01" type="number" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} /></div>
          <div className="procurement-field"><label>Method</label><select value={paymentForm.method} onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value })}>{['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER'].map((method) => <option key={method} value={method}>{method}</option>)}</select></div>
          <div className="procurement-field full"><label>Reference number</label><input maxLength={255} value={paymentForm.referenceNumber} onChange={(e) => setPaymentForm({ ...paymentForm, referenceNumber: e.target.value })} /></div>
        </div>
        <div className="procurement-modal-actions"><button type="button" className="procurement-button" onClick={onClose}>Cancel</button><button type="submit" className="procurement-button primary" disabled={saving}>Confirm payment</button></div>
      </form>
    </Modal>
  );

  if (modal.type === 'return') return (
    <Modal title="Return stock to supplier" onClose={onClose}>
      <form onSubmit={submitReturn}>
        <div className="procurement-form-grid">
          <div className="procurement-field"><label>Credit-note number</label><input required maxLength={120} value={returnForm.creditNoteNumber} onChange={(e) => setReturnForm({ ...returnForm, creditNoteNumber: e.target.value })} /></div>
          <div className="procurement-field full"><label>Reason</label><textarea required maxLength={500} value={returnForm.reason} onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })} /></div>
          <div className="procurement-field"><label>Purchase-order item</label><select required value={returnForm.items[0].purchaseOrderItemId} onChange={(e) => setReturnForm((current) => ({ ...current, items: [{ ...current.items[0], purchaseOrderItemId: e.target.value }] }))}><option value="">Select item</option>{modal.order.items?.map((item) => <option key={item.id} value={item.id}>{item.productName}</option>)}</select></div>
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
                    {batch?.availableQuantity !== undefined ? ` · ${batch.availableQuantity} on hand` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="procurement-field"><label>Quantity</label><input required type="number" min="1" step="1" value={returnForm.items[0].quantity} onChange={(e) => setReturnForm((current) => ({ ...current, items: [{ ...current.items[0], quantity: e.target.value }] }))} /></div>
        </div>
        <p className="procurement-notice">The credit amount is calculated by the backend from order cost and tax. Returned stock is held from sale.</p>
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
