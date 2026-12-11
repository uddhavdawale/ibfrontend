import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listRetailSuppliers } from '../retailProcurement/retailProcurementService.js';
import { listSuppliers } from '../pharmacyProcurement/pharmacyProcurementService.js';
import { normalizeSupplierDirectoryPage } from './supplierDirectoryUtils.js';
import './SupplierDirectoryPage.css';

const PAGE_SIZE = 50;

const getErrorMessage = (error) => {
  if (error?.status === 401) return 'Your session has expired. Sign in again to continue.';
  if (error?.status === 403) return 'You do not have permission to view this store’s suppliers.';
  if (error?.status === 404) return 'Supplier directory is not available for this store.';
  return error?.message || 'Suppliers could not be loaded. Check your connection and try again.';
};

const displayValue = (value) => String(value ?? '').trim() || '—';

const SupplierDirectoryPage = ({ retail = false }) => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const procurementPath = retail ? '/retail/procurement' : '/procurement';

  useEffect(() => {
    let active = true;
    const loadSuppliers = async () => {
      setLoading(true);
      setError('');
      try {
        const payload = retail
          ? await listRetailSuppliers(currentPage, PAGE_SIZE)
          : await listSuppliers(currentPage, PAGE_SIZE);
        const result = normalizeSupplierDirectoryPage(payload, currentPage);
        if (!active) return;
        const lastPage = Math.max(result.totalPages - 1, 0);
        if (currentPage > lastPage) {
          setCurrentPage(lastPage);
          return;
        }
        setSuppliers(result.suppliers);
        setCurrentPage(result.page);
        setTotalPages(result.totalPages);
        setTotalElements(result.totalElements);
      } catch (loadError) {
        if (!active) return;
        setSuppliers([]);
        setTotalPages(1);
        setTotalElements(0);
        setError(getErrorMessage(loadError));
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSuppliers();
    return () => {
      active = false;
    };
  }, [currentPage, refreshKey, retail]);

  const firstSupplier = totalElements > 0 ? currentPage * PAGE_SIZE + 1 : 0;
  const lastSupplier = Math.min((currentPage + 1) * PAGE_SIZE, totalElements);

  return (
    <main className="supplier-directory-page">
      <header className="supplier-directory-header">
        <div>
          <button type="button" className="supplier-directory-back" onClick={() => navigate('/dashboard')}>
            ← Back to dashboard
          </button>
          <p className="supplier-directory-eyebrow">Store directory</p>
          <h1>Suppliers</h1>
          <p>Only suppliers associated with this store are shown here.</p>
        </div>
        <div className="supplier-directory-actions">
          <button
            type="button"
            className="supplier-directory-button secondary"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={loading}
          >
            Refresh
          </button>
          <button
            type="button"
            className="supplier-directory-button primary"
            onClick={() => navigate(procurementPath)}
          >
            Manage suppliers
          </button>
        </div>
      </header>

      <section className="supplier-directory-panel" aria-label="Store suppliers">
        <div className="supplier-directory-summary">
          <h2>Supplier list</h2>
          {!loading && !error && (
            <span>
              {totalElements === 0
                ? 'No suppliers'
                : `Showing ${firstSupplier}–${lastSupplier} of ${totalElements}`}
            </span>
          )}
        </div>

        {loading && <p className="supplier-directory-message" role="status">Loading this store’s suppliers…</p>}
        {error && (
          <div className="supplier-directory-message error" role="alert">
            <span>{error}</span>
            <button type="button" className="supplier-directory-button secondary" onClick={() => setRefreshKey((key) => key + 1)}>
              Try again
            </button>
          </div>
        )}
        {!loading && !error && suppliers.length === 0 && (
          <div className="supplier-directory-empty">
            <h3>No suppliers linked yet</h3>
            <p>Add a supplier in procurement and it will appear here for this store.</p>
            <button type="button" className="supplier-directory-button primary" onClick={() => navigate(procurementPath)}>
              Add or manage suppliers
            </button>
          </div>
        )}
        {!loading && !error && suppliers.length > 0 && (
          <>
            <div className="supplier-directory-table-wrap">
              <table className="supplier-directory-table">
                <thead>
                  <tr>
                    <th scope="col">Supplier</th>
                    <th scope="col">Contact person</th>
                    <th scope="col">Phone</th>
                    <th scope="col">Email</th>
                    <th scope="col">GSTIN</th>
                    <th scope="col">Address</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td data-label="Supplier"><strong>{displayValue(supplier.name)}</strong></td>
                      <td data-label="Contact person">{displayValue(supplier.contactName)}</td>
                      <td data-label="Phone">{displayValue(supplier.phone)}</td>
                      <td data-label="Email">{displayValue(supplier.email)}</td>
                      <td data-label="GSTIN">{displayValue(supplier.gstin)}</td>
                      <td data-label="Address">{displayValue(supplier.address)}</td>
                      <td data-label="Status">
                        <span className={`supplier-directory-status${supplier.active === false ? ' inactive' : ''}`}>
                          {supplier.active === false ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <nav className="supplier-directory-pagination" aria-label="Supplier list pages">
                <button
                  type="button"
                  className="supplier-directory-button secondary"
                  onClick={() => setCurrentPage((page) => Math.max(0, page - 1))}
                  disabled={loading || currentPage <= 0}
                >
                  Previous
                </button>
                <span>Page {currentPage + 1} of {totalPages}</span>
                <button
                  type="button"
                  className="supplier-directory-button secondary"
                  onClick={() => setCurrentPage((page) => Math.min(totalPages - 1, page + 1))}
                  disabled={loading || currentPage + 1 >= totalPages}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
};

export default SupplierDirectoryPage;
