import React, { useEffect, useState } from 'react';
import CustomerLedgerPage from '../customerLedger/CustomerLedgerPage';
import SalesLedgerPage from '../salesLedger/SalesLedgerPage';
import SupplierLedgerPage from '../supplierLedger/SupplierLedgerPage';
import InventoryLedgerPage from './InventoryLedgerPage';
import './LedgerHubPage.css';

const LedgerHubPage = ({ initialView = 'sales', onBackToDashboard, allowedViews = ['sales', 'customer', 'inventory'] }) => {
  const [selectedView, setSelectedView] = useState(
    allowedViews.includes(initialView) ? initialView : (allowedViews[0] || 'sales')
  );
  const fallbackView = allowedViews.includes(initialView) ? initialView : (allowedViews[0] || 'sales');
  const activeView = allowedViews.includes(selectedView) ? selectedView : fallbackView;

  useEffect(() => {
    if (selectedView !== activeView) setSelectedView(activeView);
  }, [activeView, selectedView]);

  return (
    <section className="ledger-hub">
      <nav className="ledger-hub-tabs" aria-label="Ledger types">
        {allowedViews.includes('sales') && <button type="button" className={activeView === 'sales' ? 'active' : ''} onClick={() => setSelectedView('sales')}>Sales ledger</button>}
        {allowedViews.includes('customer') && <button type="button" className={activeView === 'customer' ? 'active' : ''} onClick={() => setSelectedView('customer')}>Customer ledger</button>}
        {allowedViews.includes('supplier') && <button type="button" className={activeView === 'supplier' ? 'active' : ''} onClick={() => setSelectedView('supplier')}>Supplier ledger</button>}
        {allowedViews.includes('inventory') && <button type="button" className={activeView === 'inventory' ? 'active' : ''} onClick={() => setSelectedView('inventory')}>Inventory ledger</button>}
      </nav>
      {activeView === 'sales' && allowedViews.includes('sales') && <SalesLedgerPage onBackToDashboard={onBackToDashboard} />}
      {activeView === 'customer' && allowedViews.includes('customer') && <CustomerLedgerPage onBackToDashboard={onBackToDashboard} />}
      {activeView === 'supplier' && allowedViews.includes('supplier') && <SupplierLedgerPage onBackToDashboard={onBackToDashboard} />}
      {activeView === 'inventory' && allowedViews.includes('inventory') && <InventoryLedgerPage onBackToDashboard={onBackToDashboard} />}
    </section>
  );
};

export default LedgerHubPage;
