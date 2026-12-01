import React from 'react';
import InventoryReport from '../../Inventory/InventoryReport';

const InventoryLedgerPage = ({ onBackToDashboard }) => (
  <InventoryReport onBackToDashboard={onBackToDashboard} embedded />
);

export default InventoryLedgerPage;
