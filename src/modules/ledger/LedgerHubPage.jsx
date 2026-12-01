import React, { useState } from 'react';
import CustomerLedgerPage from '../customerLedger/CustomerLedgerPage';
import SalesLedgerPage from '../salesLedger/SalesLedgerPage';
import InventoryLedgerPage from './InventoryLedgerPage';
import './LedgerHubPage.css';

const LedgerHubPage = ({ initialView = 'sales', onBackToDashboard, allowedViews = ['sales', 'customer', 'inventory'] }) => {
  const [activeView, setActiveView] = useState(
    allowedViews.includes(initialView) ? initialView : (allowedViews[0] || 'sales')
  );

  return (
    <section className="ledger-hub">
      <nav className="ledger-hub-tabs" aria-label="Ledger types">
        {allowedViews.includes('sales') && <button type="button" className={activeView === 'sales' ? 'active' : ''} onClick={() => setActiveView('sales')}>Sales ledger</button>}
        {allowedViews.includes('customer') && <button type="button" className={activeView === 'customer' ? 'active' : ''} onClick={() => setActiveView('customer')}>Customer ledger</button>}
        {allowedViews.includes('inventory') && <button type="button" className={activeView === 'inventory' ? 'active' : ''} onClick={() => setActiveView('inventory')}>Inventory ledger</button>}
      </nav>
      {activeView === 'sales' && <SalesLedgerPage onBackToDashboard={onBackToDashboard} />}
      {activeView === 'customer' && <CustomerLedgerPage onBackToDashboard={onBackToDashboard} />}
      {activeView === 'inventory' && <InventoryLedgerPage onBackToDashboard={onBackToDashboard} />}
    </section>
  );
};

export default LedgerHubPage;
