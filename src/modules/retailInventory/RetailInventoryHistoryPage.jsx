import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { API_ENDPOINTS, apiFetch } from '../../Config/api.js';
import { formatQuantityWithUnit, getProductUnitConfiguration } from '../../utils/pharmacyUnits.js';
import { listRetailInventoryMovements } from '../retailProcurement/retailProcurementService.js';
import './RetailInventoryHistoryPage.css';

const MOVEMENT_TYPES = [
  'SALE',
  'SALE_CANCEL',
  'ADJUSTMENT',
  'WRITE_OFF',
  'UPLOAD',
  'RETURN',
  'EXCHANGE',
  'RECEIPT',
];

const PAGE_SIZE_OPTIONS = [25, 50, 100];

const readProduct = async (productId) => {
  const response = await apiFetch(API_ENDPOINTS.productById(productId), { omitTenantId: true });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || `Product details could not be loaded (${response.status}).`);
  return payload?.data ?? payload;
};

const toInstant = (value, endOfDay = false) => {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

const formatTimestamp = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const formatChange = (quantity, unit) => {
  const amount = Number(quantity);
  if (!Number.isFinite(amount)) return '—';
  return `${amount > 0 ? '+' : ''}${formatQuantityWithUnit(amount, unit)}`;
};

const RetailInventoryHistoryPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const productId = searchParams.get('productId') || '';
  const [product, setProduct] = useState(null);
  const [productError, setProductError] = useState('');
  const [productLoading, setProductLoading] = useState(false);
  const [movementType, setMovementType] = useState(searchParams.get('movementType') || '');
  const [referenceType, setReferenceType] = useState(searchParams.get('referenceType') || '');
  const [referenceId, setReferenceId] = useState(searchParams.get('referenceId') || '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState(() => ({
    movementType: searchParams.get('movementType') || '',
    referenceType: searchParams.get('referenceType') || '',
    referenceId: searchParams.get('referenceId') || '',
  }));
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!productId) {
      setProduct(null);
      setProductError('');
      return undefined;
    }

    let active = true;
    setProductLoading(true);
    setProductError('');
    readProduct(productId)
      .then((data) => {
        if (active) setProduct(data);
      })
      .catch((loadError) => {
        if (active) {
          setProduct(null);
          setProductError(loadError.message || 'Product details could not be loaded.');
        }
      })
      .finally(() => {
        if (active) setProductLoading(false);
      });
    return () => { active = false; };
  }, [productId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    listRetailInventoryMovements({
      productId,
      ...filters,
      from: filters.from,
      to: filters.to,
      page,
      size: pageSize,
    })
      .then((payload) => {
        if (!Array.isArray(payload?.content)) {
          throw new Error('Stock history returned an invalid page. Please retry.');
        }
        if (active) setResult(payload);
      })
      .catch((loadError) => {
        if (!active) return;
        setResult(null);
        if (loadError.status === 404) {
          setError('Stock history is unavailable for this store.');
        } else if (loadError.status === 400) {
          setError(`Check the filters and date range. ${loadError.message}`);
        } else if (loadError.status === 403) {
          setError('You do not have permission to view stock history.');
        } else {
          setError(loadError.message || 'Stock history could not be loaded. Check your connection and retry.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [filters, page, pageSize, productId]);

  const applyFilters = (event) => {
    event.preventDefault();
    if (fromDate && toDate && new Date(fromDate) > new Date(toDate)) {
      setError('The start date must be on or before the end date.');
      return;
    }
    const requestedFrom = toInstant(fromDate);
    const requestedTo = toInstant(toDate, true);
    if (requestedFrom && requestedTo
      && new Date(requestedTo) - new Date(requestedFrom) > 366 * 24 * 60 * 60 * 1000) {
      setError('Choose a date range of no more than 366 days.');
      return;
    }
    setError('');
    setPage(0);
    setFilters({
      movementType,
      referenceType: referenceType.trim(),
      referenceId: referenceId.trim(),
      from: requestedFrom,
      to: requestedTo,
    });
  };

  const currentProduct = product?.data ?? product?.product ?? product;
  const productUnits = getProductUnitConfiguration(currentProduct || {});
  const currentQuantity = currentProduct?.quantity
    ?? currentProduct?.stock
    ?? currentProduct?.qty;
  const currentPage = Number(result?.number ?? page);
  const totalPages = Number(result?.totalPages ?? 0);

  return (
    <main className="retail-history-page">
      <header className="retail-history-header">
        <button type="button" className="retail-history-back" onClick={() => navigate(-1)}>← Back</button>
        <div>
          <p className="retail-history-kicker">RETAIL INVENTORY</p>
          <h1>Stock history</h1>
          {productId && (
            <p className="retail-history-product">
              {productLoading
                ? 'Loading product…'
                : currentProduct
                  ? `${currentProduct.name || `Product #${productId}`} · On hand: ${formatQuantityWithUnit(currentQuantity, productUnits.inventoryUnit)}`
                  : `Product #${productId}`}
            </p>
          )}
          {!filters.from && !filters.to && <p>Showing the most recent 30 days · newest first</p>}
        </div>
      </header>

      {productError && <p className="retail-history-error" role="alert">{productError}</p>}

      <form className="retail-history-filters" onSubmit={applyFilters}>
        <label>
          Movement type
          <select value={movementType} onChange={(event) => setMovementType(event.target.value)}>
            <option value="">All movement types</option>
            {MOVEMENT_TYPES.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label>
          From
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </label>
        <label>
          Reference type
          <input value={referenceType} onChange={(event) => setReferenceType(event.target.value)} />
        </label>
        <label>
          Reference ID
          <input value={referenceId} onChange={(event) => setReferenceId(event.target.value)} />
        </label>
        <label>
          Rows per page
          <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }}>
            {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <button type="submit" className="retail-history-apply">Apply filters</button>
      </form>

      {error && (
        <div className="retail-history-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setFilters((current) => ({ ...current }))}>Retry</button>
        </div>
      )}

      <div className="retail-history-table-wrap">
        <table className="retail-history-table">
          <thead>
            <tr>
              <th>Occurred</th>
              <th>Product</th>
              <th>Movement</th>
              <th>Change</th>
              <th>Before</th>
              <th>After</th>
              <th>Reference</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {!loading && result?.content?.map((movement) => {
              const unit = movement.inventoryUnit || 'unit';
              return (
                <tr key={movement.id}>
                  <td>{formatTimestamp(movement.occurredAt)}</td>
                  <td>{movement.productName || `Product #${movement.productId}`}{movement.sku ? <small>{movement.sku}</small> : null}</td>
                  <td>{String(movement.movementType || '—').replaceAll('_', ' ')}</td>
                  <td className={Number(movement.deltaQuantity) < 0 ? 'retail-history-negative' : 'retail-history-positive'}>
                    {formatChange(movement.deltaQuantity, unit)}
                  </td>
                  <td>{formatQuantityWithUnit(movement.quantityBefore, unit)}</td>
                  <td>{formatQuantityWithUnit(movement.quantityAfter, unit)}</td>
                  <td>{movement.referenceType || movement.referenceId
                    ? <>{movement.referenceType || '—'}{movement.referenceId && <small>{movement.referenceId}</small>}</>
                    : '—'}</td>
                  <td>{movement.note || '—'}</td>
                </tr>
              );
            })}
            {!loading && result?.content?.length === 0 && (
              <tr><td colSpan="8">No stock movements found for these filters.</td></tr>
            )}
          </tbody>
        </table>
        {loading && <p className="retail-history-state" role="status">Loading stock history…</p>}
      </div>

      <footer className="retail-history-pagination">
        <span>{Number(result?.totalElements || 0)} movements · Page {totalPages ? currentPage + 1 : 0} of {totalPages}</span>
        <div>
          <button type="button" disabled={loading || currentPage <= 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <button type="button" disabled={loading || !totalPages || currentPage + 1 >= totalPages} onClick={() => setPage(currentPage + 1)}>Next</button>
        </div>
      </footer>
    </main>
  );
};

export default RetailInventoryHistoryPage;
