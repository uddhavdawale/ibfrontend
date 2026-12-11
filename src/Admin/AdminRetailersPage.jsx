import React, { useEffect, useMemo, useState } from 'react';
import AdminLayout, { StatusBadge } from './AdminLayout';
import { retailers as fallbackRetailers } from './adminData';
import { API_ENDPOINTS, apiFetch } from '../Config/api';

const getRetailerStoreType = (retailer) => {
  const rawStoreType = [retailer.storeType, retailer.shopType, retailer.businessType]
    .find((value) => typeof value === 'string' && value.trim());
  if (!rawStoreType) return 'Not specified';

  const normalizedType = rawStoreType.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const labels = {
    medical: 'Medical Store',
    'medical store': 'Medical Store',
    pharma: 'Pharmacy',
    'pharma store': 'Pharmacy',
    pharmacy: 'Pharmacy',
    kirana: 'Kirana / Grocery',
    grocery: 'Kirana / Grocery',
    'kirana / grocery': 'Kirana / Grocery',
    clothing: 'Clothing Store',
    clothes: 'Clothing Store',
    apparel: 'Clothing Store',
    'clothing shop': 'Clothing Store',
    'clothes shop': 'Clothing Store',
  };

  return labels[normalizedType]
    || normalizedType.replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const normalizeRetailer = (retailer = {}) => ({
  id: retailer.id || retailer.retailerId || retailer.businessId || 'N/A',
  businessName: retailer.businessName || retailer.name || retailer.shopName || 'Unknown retailer',
  ownerName: retailer.ownerName || retailer.owner || retailer.contactName || 'Unknown owner',
  email: retailer.email || retailer.ownerEmail || '',
  phone: retailer.phone || retailer.contactPhone || '',
  gstin: retailer.gstin || retailer.taxId || 'N/A',
  city: retailer.city || 'N/A',
  state: retailer.state || 'N/A',
  status: retailer.status || retailer.approvalStatus || 'Pending',
  storeType: getRetailerStoreType(retailer),
  assignedAdmin: retailer.assignedAdmin || retailer.assignee || 'Unassigned',
  createdAt: retailer.createdAt || retailer.created_on || retailer.submittedOn || '',
  approvedAt: retailer.approvedAt || retailer.approved_at || null,
});

const normalizedFallbackRetailers = fallbackRetailers.map(normalizeRetailer);

const normalizedRetailerStatus = (status) => String(status || '').trim().toUpperCase();
const getRetailerToggleAction = (status) => {
  const normalizedStatus = normalizedRetailerStatus(status);
  if (normalizedStatus === 'DISABLED') return 'enable';
  if (normalizedStatus === 'APPROVED' || normalizedStatus === 'ACTIVE') return 'disable';
  return null;
};

const statusByAction = {
  approve: 'APPROVED',
  reject: 'REJECTED',
  'request-info': 'MORE_INFO_REQUIRED',
  block: 'BLOCKED',
  disable: 'DISABLED',
  enable: 'APPROVED',
};

const extractRetailersList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.content)) return payload.content;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.retailers)) return payload.retailers;
  return [];
};

const AdminRetailersPage = ({ onLogout }) => {
  const [search, setSearch] = useState('');
  const [retailers, setRetailers] = useState(normalizedFallbackRetailers);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;

    const loadRetailers = async () => {
      try {
        const response = await apiFetch(API_ENDPOINTS.adminRetailers);
        if (!response.ok) throw new Error('Retailers request failed');
        const payload = await response.json().catch(() => ({}));
        const list = extractRetailersList(payload).map(normalizeRetailer);
        if (active) setRetailers(list.length ? list : normalizedFallbackRetailers);
      } catch {
        if (active) setRetailers(normalizedFallbackRetailers);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadRetailers();
    return () => { active = false; };
  }, [refreshKey]);

  const handleRefresh = () => {
    setLoading(true);
    setRefreshKey((value) => value + 1);
  };

  const handleAction = async (retailerId, action) => {
    try {
      const response = await apiFetch(API_ENDPOINTS.adminRetailerAction(retailerId, action), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });

      if (!response.ok) {
        throw new Error('Action failed');
      }

      const payload = await response.json().catch(() => ({}));
      setRetailers((current) => current.map((retailer) => {
        if (retailer.id !== retailerId) return retailer;
        const nextStatus = payload.status || statusByAction[action] || retailer.status;
        return { ...retailer, status: nextStatus };
      }));
    } catch {
      alert('Unable to update retailer status right now.');
    }
  };

  const filteredRetailers = useMemo(() => {
    if (!search.trim()) return retailers;
    const term = search.toLowerCase();
    return retailers.filter((retailer) => (
      String(retailer.businessName || '').toLowerCase().includes(term)
      || String(retailer.ownerName || '').toLowerCase().includes(term)
      || String(retailer.email || '').toLowerCase().includes(term)
      || String(retailer.storeType || '').toLowerCase().includes(term)
      || String(retailer.city || '').toLowerCase().includes(term)
      || String(retailer.state || '').toLowerCase().includes(term)
      || String(retailer.gstin || '').toLowerCase().includes(term)
    ));
  }, [search, retailers]);

  return (
    <AdminLayout title="Retailer management" subtitle="Search, filter, review, and act on retailer approval status and onboarding records." currentUser="Store Admin" onLogout={onLogout} onRefresh={handleRefresh}>
      {loading && <p className="muted-text">Loading retailer list…</p>}
      <div className="admin-toolbar">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by business name, owner, store type, email, GST, city or state"
          className="admin-input"
        />
        <button className="admin-primary-button">Export CSV</button>
      </div>

      <section className="admin-panel">
        <div className="admin-panel-header">
          <h2>Retailer list</h2>
        </div>

        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Retailer</th>
                <th>Owner</th>
                <th>Store type</th>
                <th>Location</th>
                <th>Status</th>
                <th>Assigned admin</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredRetailers.map((retailer) => (
                <tr key={retailer.id}>
                  <td>
                    <strong>{retailer.businessName}</strong>
                    <div className="muted-text">{retailer.id}</div>
                  </td>
                  <td>{retailer.ownerName}</td>
                  <td>{retailer.storeType}</td>
                  <td>{retailer.city}, {retailer.state}</td>
                  <td><StatusBadge status={retailer.status} /></td>
                  <td>{retailer.assignedAdmin}</td>
                  <td>
                    <div className="admin-row-actions">
                      {getRetailerToggleAction(retailer.status) && (
                        <button
                          className="admin-row-button"
                          onClick={() => handleAction(retailer.id, getRetailerToggleAction(retailer.status))}
                        >
                          {getRetailerToggleAction(retailer.status) === 'enable' ? 'Enable' : 'Disable'}
                        </button>
                      )}
                      <button className="admin-row-button" onClick={() => handleAction(retailer.id, 'approve')}>Approve</button>
                      <button className="admin-row-button" onClick={() => handleAction(retailer.id, 'request-info')}>Info</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AdminLayout>
  );
};

export default AdminRetailersPage;
