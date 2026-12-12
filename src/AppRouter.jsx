import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Dashboard from './Dashboard/DashboardEntry.jsx';
import ProfilePage from './Profile/ProfilePage.jsx';
import Login from './Login/Login.jsx';
import PasswordReset from './Login/PasswordReset.jsx';
import App from './App.jsx';
import InventoryPage from './Inventory/Inventory.jsx';
import BillingPage from './Billing/BillingPage.jsx';
import SignupPage from './Login/SignupPage.jsx';
import ContactPage from './Contact/ContactPage.jsx';
import SellPage from './sell/SellPage.jsx';
const PaymentCollectionPage = lazy(() => import('./Payments/PaymentCollectionPage.jsx'));
const ProfitGuardPage = lazy(() => import('./modules/profitGuard/ProfitGuardPage.jsx'));
const LedgerHubPage = lazy(() => import('./modules/ledger/LedgerHubPage.jsx'));
const PharmacyProcurementPage = lazy(() => import('./modules/pharmacyProcurement/PharmacyProcurementPage.jsx'));
const SupplierDirectoryPage = lazy(() => import('./modules/suppliers/SupplierDirectoryPage.jsx'));
const RetailInventoryHistoryPage = lazy(() => import('./modules/retailInventory/RetailInventoryHistoryPage.jsx'));
const InventoryReportPage = lazy(() => import('./Inventory/InventoryReport.jsx'));
const AdminHsnTaxRatesPage = lazy(() => import('./Admin/AdminHsnTaxRatesPage.jsx'));
import MfaScreen from './auth/mfa/MfaScreen.jsx';
import AccessDenied from './Security/AccessDenied.jsx';
import UsersRolesPage from './Security/UsersRolesPage.jsx';
import StoreUsersPage from './Security/StoreUsersPage.jsx';
import CustomerPage from './Customers/CustomerPage.jsx';
import { resolveMfaContext } from './auth/mfa/mfaService.js';
import AuditPage from './Audit/AuditPage.jsx';
import AdminDashboardPage from './Admin/AdminDashboardPage.jsx';
import AdminRetailersPage from './Admin/AdminRetailersPage.jsx';
const AdminOrganizationsPage = lazy(() => import('./Admin/AdminOrganizationsPage.jsx'));
import AdminReportsPage from './Admin/AdminReportsPage.jsx';
import AdminSignupApprovalsPage from './Admin/AdminSignupApprovalsPage.jsx';
import AdminUsersPage from './Admin/AdminUsersPage.jsx';
import AdminAuditLogsPage from './Admin/AdminAuditLogsPage.jsx';
import { API_ENDPOINTS, apiFetch, refreshAccessToken, setAccessToken, getAccessToken, setUnauthorizedHandler, logoutRequest, clearAuthState, emitAuthLogout, emitAuthToast, getCurrentUserProfile, advanceAuthSessionRevision } from './Config/api.js';
import { normalizeStoreRole, canAccessBilling, canAccessInventory, canAccessRetailInventoryHistory, canAccessSellOrders, canAccessFinance, canWriteFinance, canAccessAdminPanel, canManageUsers, canAccessAudit, canAccessCashCollectionTickets, canWritePharmacyProcurement, isCashCollectionSeller, isStoreAdmin } from './Security/storeRoles.js';
import logger from './utils/logger.js';
import { isMedicalPharmacyStoreProfile } from './utils/pharmacyUnits.js';
import { stripSensitiveFieldsForStorage } from './utils/sensitiveFieldEncryption.js';

const clearAuthStorage = () => {
  clearAuthState();
  setAccessToken(null);
  localStorage.removeItem('pendingMfaUser');
  localStorage.removeItem('shopProfile');
  sessionStorage.removeItem('mfaVerified');
};

const clearScopedShopProfiles = () => {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('shopProfile:'))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore storage access errors.
  }
};

const SESSION_VALIDATION_INTERVAL_MS = 2 * 60 * 1000;
const SESSION_VALIDATION_MIN_GAP_MS = 30 * 1000;

const AppRoutes = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [pharmacyInventoryEnabled, setPharmacyInventoryEnabled] = useState(false);
  const [medicalUnitsEnabled, setMedicalUnitsEnabled] = useState(false);
  const [storeType, setStoreType] = useState('');
  const [businessCategory, setBusinessCategory] = useState('');
  const [pharmacyProfileLoading, setPharmacyProfileLoading] = useState(false);
  const lastSessionValidationAtRef = useRef(0);
  const sessionValidationInFlightRef = useRef(false);
  const authTransitionVersionRef = useRef(0);

  const logoutUser = useCallback(async (callBackend = true) => {
    authTransitionVersionRef.current += 1;
    advanceAuthSessionRevision();
    try {
      if (callBackend) await logoutRequest().catch(() => {});
    } finally {
      clearAuthStorage();
      emitAuthLogout();
      setIsAuthenticated(false);
      setUser(null);
      setPharmacyInventoryEnabled(false);
      setMedicalUnitsEnabled(false);
      setStoreType('');
      setBusinessCategory('');
      setPharmacyProfileLoading(false);
      if (window.location.pathname !== '/login') {
        navigate('/login', { replace: true });
      }
    }
  }, [navigate]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logoutUser(false);
    });
    return () => setUnauthorizedHandler(null);
  }, [logoutUser]);

  const pharmacyProfileKey = String(
    user?.tenantId
    ?? user?.tenant?.id
    ?? user?.storeId
    ?? user?.organizationId
    ?? user?.username
    ?? user?.userName
    ?? ''
  );

  useEffect(() => {
    if (!isAuthenticated || !pharmacyProfileKey) {
      setPharmacyInventoryEnabled(false);
      setMedicalUnitsEnabled(false);
      setStoreType('');
      setBusinessCategory('');
      setPharmacyProfileLoading(false);
      return undefined;
    }

    let active = true;
    const transitionVersion = authTransitionVersionRef.current;
    const isCurrentTransition = () => active && transitionVersion === authTransitionVersionRef.current;
    setPharmacyInventoryEnabled(false);
    setMedicalUnitsEnabled(false);
    setStoreType('');
    setBusinessCategory('');
    setPharmacyProfileLoading(true);

    const loadTenantStoreProfile = async () => {
      try {
        const isAdmin = isStoreAdmin(user?.role);
        const response = await apiFetch(isAdmin ? API_ENDPOINTS.tenantStoreProfile : API_ENDPOINTS.shopProfile);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || `Store profile could not be loaded (${response.status})`);
        }
        const storeProfile = isAdmin
          ? payload?.storeProfile ?? payload?.data?.storeProfile ?? payload?.data ?? payload
          : payload?.shop ?? payload?.data?.shop ?? payload?.data ?? payload;
        if (!storeProfile || typeof storeProfile !== 'object') {
          throw new Error('Store profile response is invalid.');
        }
        if (isCurrentTransition()) {
          setStoreType(String(storeProfile.storeType || '').toUpperCase());
          setBusinessCategory(String(storeProfile.businessCategory || '').toUpperCase());
          setPharmacyInventoryEnabled(storeProfile.pharmacyInventoryEnabled === true);
          setMedicalUnitsEnabled(
            storeProfile.pharmacyInventoryEnabled === true
            && isMedicalPharmacyStoreProfile(storeProfile),
          );
        }
      } catch (error) {
        logger.warn('Unable to verify pharmacy inventory feature for this tenant', error);
        if (isCurrentTransition()) {
          setPharmacyInventoryEnabled(false);
          setMedicalUnitsEnabled(false);
          setStoreType('');
          setBusinessCategory('');
        }
      } finally {
        if (isCurrentTransition()) setPharmacyProfileLoading(false);
      }
    };

    loadTenantStoreProfile();
    return () => { active = false; };
  }, [isAuthenticated, pharmacyProfileKey, user]);

  const validateServerSession = useCallback(async (reason = 'periodic') => {
    if (!isAuthenticated || loading) return;
    if (sessionValidationInFlightRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const now = Date.now();
    if (now - lastSessionValidationAtRef.current < SESSION_VALIDATION_MIN_GAP_MS) return;

    sessionValidationInFlightRef.current = true;
    try {
      await getCurrentUserProfile();
      lastSessionValidationAtRef.current = now;
    } catch (error) {
      // apiFetch already handles unauthorized response by clearing auth state and invoking the unauthorized handler.
      if (reason !== 'periodic') {
        console.warn(`Session validation failed during ${reason}:`, error);
      }
    } finally {
      sessionValidationInFlightRef.current = false;
    }
  }, [isAuthenticated, loading]);

  // Do not call backend logout on beforeunload/pagehide.
  // Browser refresh also triggers these events and would invalidate refresh tokens.

  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === 'auth_logout') {
        authTransitionVersionRef.current += 1;
        clearAuthStorage();
        emitAuthToast('Your session expired. Please log in again.');
        setIsAuthenticated(false);
        setUser(null);
        setPharmacyInventoryEnabled(false);
        setMedicalUnitsEnabled(false);
        setPharmacyProfileLoading(false);
        navigate('/login', { replace: true });
      }
    };

    const onToast = (event) => {
      const message = event?.detail?.message || 'Your session expired. Please log in again.';
      setToast(message);
      window.setTimeout(() => setToast(null), 3200);
    };

    const onApiToast = (event) => {
      const message = event?.detail?.message || 'Request failed. Please try again.';
      setToast(message);
      window.setTimeout(() => setToast(null), 3200);
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('auth:toast', onToast);
    window.addEventListener('api:toast', onApiToast);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('auth:toast', onToast);
      window.removeEventListener('api:toast', onApiToast);
    };
  }, [navigate]);

  useEffect(() => {
    if (!isAuthenticated || loading) return undefined;

    const onFocus = () => {
      validateServerSession('focus');
    };

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        validateServerSession('visibility');
      }
    };

    const timer = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        validateServerSession('periodic');
      }
    }, SESSION_VALIDATION_INTERVAL_MS);

    window.addEventListener('focus', onFocus);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    // Validate immediately after auth state is restored to catch server-side revoked sessions.
    validateServerSession('startup');

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [isAuthenticated, loading, validateServerSession]);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      const transitionVersion = authTransitionVersionRef.current;
      const isCurrentTransition = () => active && transitionVersion === authTransitionVersionRef.current;
      try {
        const storedUser = localStorage.getItem('user');
        const parsedUser = storedUser ? JSON.parse(storedUser) : null;
        if (!parsedUser) {
          if (isCurrentTransition()) setLoading(false);
          return;
        }

        try {
          await refreshAccessToken(localStorage.getItem('username') || parsedUser.username || parsedUser.userName || parsedUser.name || '');
        } catch (error) {
          console.warn('Session refresh failed during app startup.', error);
          if (isCurrentTransition()) {
            if (getAccessToken()) {
              setUser(parsedUser);
              setIsAuthenticated(true);
              setPharmacyProfileLoading(true);
            } else {
              clearAuthStorage();
              emitAuthToast('Your session expired. Please log in again.');
              emitAuthLogout();
              setUser(null);
              setIsAuthenticated(false);
            }
          }
          return;
        }

        let nextUser = parsedUser;
        try {
          const profile = await getCurrentUserProfile();
          nextUser = {
            ...parsedUser,
            ...profile,
            id: profile.id ?? parsedUser.id ?? null,
            username: profile.username || profile.userName || parsedUser.username || parsedUser.userName || profile.email || parsedUser.email || 'user',
            name: profile.ownerName || profile.name || profile.businessName || parsedUser.name || parsedUser.ownerName || 'User',
            email: profile.email || parsedUser.email || '',
            role: normalizeStoreRole(profile.role || parsedUser.role),
          };
        } catch {
          // Fall back to the stored session user if the profile endpoint is unavailable.
          nextUser = {
            ...parsedUser,
            role: normalizeStoreRole(parsedUser.role),
          };
        }

        if (isCurrentTransition()) {
          setUser(nextUser);
          setIsAuthenticated(true);
          setPharmacyProfileLoading(true);
          localStorage.setItem('user', JSON.stringify(stripSensitiveFieldsForStorage(nextUser)));
        }
      } catch (error) {
        console.warn('Session restoration failed:', error);
        if (isCurrentTransition()) {
          setUser(null);
          setIsAuthenticated(false);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    restoreSession();
    return () => { active = false; };
  }, []);

  const loginUser = (userData) => {
    authTransitionVersionRef.current += 1;
    advanceAuthSessionRevision();
    const normalizedUser = {
      ...userData,
      username: userData?.username || userData?.userName || userData?.email || 'user',
      name: userData?.name || userData?.ownerName || userData?.businessName || userData?.username || 'User',
      role: normalizeStoreRole(userData?.role),
    };

    setPharmacyInventoryEnabled(false);
    setMedicalUnitsEnabled(false);
    setPharmacyProfileLoading(false);

    const backendConfig = userData?.config || {};
    const mfaEnabled = resolveMfaContext(backendConfig, userData).enabled;
    const isPlatformAdmin = canAccessAdminPanel(normalizedUser.role);

    clearScopedShopProfiles();

    if (mfaEnabled) {
      const pendingUser = { ...normalizedUser, mfaRequired: true, config: backendConfig };
      setAccessToken(null);
      sessionStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
      localStorage.removeItem('username');
      setIsAuthenticated(false);
      setUser(pendingUser);
      localStorage.removeItem('pendingMfaUser');
      navigate('/mfa', { replace: true });
      return;
    }

    setIsAuthenticated(true);
    setUser(normalizedUser);
    setPharmacyProfileLoading(true);
    localStorage.setItem('user', JSON.stringify(stripSensitiveFieldsForStorage(normalizedUser)));
    localStorage.removeItem('pendingMfaUser');
    localStorage.removeItem('shopProfile');
    navigate(isPlatformAdmin ? '/admin/dashboard' : '/dashboard', { replace: true });
  };

  const handleMfaVerified = async (verifiedUser) => {
    authTransitionVersionRef.current += 1;
    advanceAuthSessionRevision();
    const verifiedProfile = { ...(verifiedUser || {}) };
    let nextAccessToken = verifiedProfile.accessToken || verifiedProfile.token || verifiedProfile.firebaseIdToken || null;
    const refreshToken = verifiedProfile.refreshToken;
    delete verifiedProfile.accessToken;
    delete verifiedProfile.token;
    delete verifiedProfile.firebaseIdToken;
    delete verifiedProfile.refreshToken;
    delete verifiedProfile.mfaChallenge;

    const normalizedUser = {
      ...verifiedProfile,
      username: verifiedProfile?.username || verifiedProfile?.userName || verifiedProfile?.email || 'user',
      name: verifiedProfile?.name || verifiedProfile?.ownerName || verifiedProfile?.businessName || verifiedProfile?.username || 'User',
      role: normalizeStoreRole(verifiedProfile?.role),
      mfaRequired: false,
    };

    if (refreshToken) {
      sessionStorage.setItem('refreshToken', refreshToken);
    }
    localStorage.setItem('username', normalizedUser.username);
    if (!nextAccessToken) {
      try {
        nextAccessToken = await refreshAccessToken(normalizedUser.username);
      } catch (error) {
        throw new Error('Your code was accepted, but the app could not establish a session. Please sign in again or contact support.');
      }
    }

    setAccessToken(nextAccessToken);
    clearScopedShopProfiles();

    setIsAuthenticated(true);
    setUser(normalizedUser);
    setPharmacyProfileLoading(true);
    localStorage.setItem('user', JSON.stringify(stripSensitiveFieldsForStorage(normalizedUser)));
    localStorage.removeItem('pendingMfaUser');
    sessionStorage.setItem('mfaVerified', 'true');
    lastSessionValidationAtRef.current = Date.now();
    sessionValidationInFlightRef.current = false;
  };

  useEffect(() => {
    if (isAuthenticated && ['/dashboard', '/profile'].includes(location.pathname)) {
      window.history.pushState(null, null, location.pathname);
    }
  }, [isAuthenticated, location]);

  if (loading) {
    return <div className="loading-screen">Loading...</div>;
  }

  const role = normalizeStoreRole(user?.role);
  const canOpenBilling = canAccessBilling(role);
  const canOpenCashTickets = canAccessCashCollectionTickets(role);
  const isCashSeller = isCashCollectionSeller(role);
  const canOpenInventory = canAccessInventory(role);
  const canOpenSupplierLedger = canOpenBilling
    || (pharmacyInventoryEnabled && canWritePharmacyProcurement(role));
  const canOpenSellOrders = canAccessSellOrders(role);
  const canOpenAudit = canAccessAudit(role);
  const canViewAdminPanel = canAccessAdminPanel(role);
  const canManageUsersList = canManageUsers(role);
  const pharmacyProfileLoadingScreen = (
    <div className="loading-screen" role="status">Checking store setup…</div>
  );

  return (
    <>
      {toast && (
        <div className="session-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <Routes>
      <Route path="/login" element={<Login onLogin={loginUser} />} />
      <Route path="/forgot-password" element={<Login onLogin={loginUser} />} />
      <Route path="/reset-password" element={<PasswordReset />} />
      <Route
        path="/mfa"
        element={user?.mfaRequired
          ? <MfaScreen user={user} onVerified={handleMfaVerified} onCancel={logoutUser} />
          : user?.mfaVerified && !isAuthenticated
            ? <div className="loading-screen" role="status">Completing sign-in...</div>
            : isAuthenticated
              ? <Navigate to={canAccessAdminPanel(role) ? '/admin/dashboard' : '/dashboard'} replace />
              : <Navigate to="/login" replace />}
      />
      <Route path="/" element={!isAuthenticated ? <App /> : (canAccessAdminPanel(role) ? <Navigate to="/admin/dashboard" replace /> : <Navigate to="/dashboard" replace />)} />
      <Route path="/dashboard" element={isAuthenticated ? (canAccessAdminPanel(role) ? <Navigate to="/admin/dashboard" replace /> : isCashSeller ? <Suspense fallback={<div className="loading-screen" role="status">Loading cash collections…</div>}><PaymentCollectionPage /></Suspense> : pharmacyProfileLoading ? pharmacyProfileLoadingScreen : <Dashboard key={pharmacyProfileKey} username={user?.name || ''} onLogout={logoutUser} pharmacyInventoryEnabled={pharmacyInventoryEnabled} medicalUnitsEnabled={medicalUnitsEnabled} pharmacyProfileLoading={pharmacyProfileLoading} retailProcurementEnabled={storeType === 'RETAIL'} retailInventoryEnabled={storeType === 'RETAIL'} />) : <Navigate to="/login" replace />} />
      <Route path="/profile" element={isAuthenticated ? <ProfilePage key={pharmacyProfileKey} username={user?.name || ''} onLogout={logoutUser} /> : <Navigate to="/login" replace />} />
      <Route path="/profit" element={isAuthenticated ? (canAccessFinance(role) ? <Suspense fallback={<div className="loading-screen" role="status">Loading Profit &amp; Stock Guard…</div>}><ProfitGuardPage canWrite={canWriteFinance(role)} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/profit', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/billing" element={isAuthenticated ? (canOpenBilling ? pharmacyProfileLoading ? pharmacyProfileLoadingScreen : <BillingPage key={pharmacyProfileKey} pharmacyInventoryEnabled={pharmacyInventoryEnabled} /> : <Navigate to="/access-denied" state={{ from: '/billing', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/ledger" element={isAuthenticated ? ((canOpenBilling || canOpenInventory || canOpenSupplierLedger) ? <Suspense fallback={<div className="loading-screen" role="status">Loading ledgers…</div>}><LedgerHubPage key={pharmacyProfileKey} allowedViews={[
        ...(canOpenBilling ? ['sales', 'customer'] : []),
        ...(canOpenSupplierLedger ? ['supplier'] : []),
        ...(canOpenInventory ? ['inventory'] : []),
      ]} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/ledger', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/inventory/report" element={isAuthenticated ? (canOpenInventory ? pharmacyProfileLoading ? pharmacyProfileLoadingScreen : pharmacyInventoryEnabled ? <InventoryPage key={pharmacyProfileKey} pharmacyInventoryEnabled medicalUnitsEnabled={medicalUnitsEnabled} /> : <Suspense fallback={<div className="loading-screen" role="status">Loading inventory report…</div>}><InventoryReportPage /></Suspense> : <Navigate to="/access-denied" state={{ from: '/inventory/report', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/inventory" element={isAuthenticated ? (canOpenInventory ? pharmacyProfileLoading ? pharmacyProfileLoadingScreen : <InventoryPage key={pharmacyProfileKey} pharmacyInventoryEnabled={pharmacyInventoryEnabled} medicalUnitsEnabled={medicalUnitsEnabled} retailInventoryEnabled={storeType === 'RETAIL'} /> : <Navigate to="/access-denied" state={{ from: '/inventory', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/retail/inventory/history" element={isAuthenticated ? (pharmacyProfileLoading ? pharmacyProfileLoadingScreen : storeType === 'RETAIL' && canAccessRetailInventoryHistory(role) ? <Suspense fallback={<div className="loading-screen" role="status">Loading stock history…</div>}><RetailInventoryHistoryPage key={pharmacyProfileKey} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/retail/inventory/history', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/procurement" element={isAuthenticated ? (pharmacyProfileLoading ? pharmacyProfileLoadingScreen : pharmacyInventoryEnabled ? <Suspense fallback={<div className="loading-screen" role="status">Loading supplier procurement…</div>}><PharmacyProcurementPage key={pharmacyProfileKey} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/procurement', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/retail/procurement" element={isAuthenticated ? (pharmacyProfileLoading ? pharmacyProfileLoadingScreen : storeType === 'RETAIL' ? <Suspense fallback={<div className="loading-screen" role="status">Loading supplier procurement…</div>}><PharmacyProcurementPage key={pharmacyProfileKey} retail businessCategory={businessCategory} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/retail/procurement', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/suppliers" element={isAuthenticated ? (canManageUsersList ? pharmacyProfileLoading ? pharmacyProfileLoadingScreen : storeType === 'RETAIL' ? <Suspense fallback={<div className="loading-screen" role="status">Loading store suppliers…</div>}><SupplierDirectoryPage key={pharmacyProfileKey} retail /></Suspense> : pharmacyInventoryEnabled ? <Suspense fallback={<div className="loading-screen" role="status">Loading store suppliers…</div>}><SupplierDirectoryPage key={pharmacyProfileKey} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/suppliers', role }} replace /> : <Navigate to="/access-denied" state={{ from: '/suppliers', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/customer" element={isAuthenticated ? <CustomerPage key={pharmacyProfileKey} /> : <Navigate to="/login" replace />} />
      <Route path="/customers" element={isAuthenticated ? <CustomerPage key={pharmacyProfileKey} /> : <Navigate to="/login" replace />} />
      <Route path="/sell" element={isAuthenticated ? (canOpenSellOrders ? <SellPage key={pharmacyProfileKey} pharmacyInventoryEnabled={pharmacyInventoryEnabled} /> : <Navigate to="/access-denied" state={{ from: '/sell', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/payments" element={isAuthenticated ? (canOpenSellOrders || canOpenCashTickets ? <Suspense fallback={<div className="loading-screen" role="status">Loading payment tools…</div>}><PaymentCollectionPage /></Suspense> : <Navigate to="/access-denied" state={{ from: '/payments', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/audit" element={isAuthenticated ? (canOpenAudit ? <AuditPage /> : <Navigate to="/access-denied" state={{ from: '/audit', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin" element={isAuthenticated ? (canViewAdminPanel ? <Navigate to="/admin/dashboard" replace /> : <Navigate to="/access-denied" state={{ from: '/admin', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/dashboard" element={isAuthenticated ? (canViewAdminPanel ? <AdminDashboardPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/dashboard', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/hsn-tax-rates" element={isAuthenticated ? (canViewAdminPanel ? <Suspense fallback={<div className="loading-screen" role="status">Loading HSN/SAC rate management…</div>}><AdminHsnTaxRatesPage onLogout={logoutUser} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/admin/hsn-tax-rates', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/retailers" element={isAuthenticated ? (canViewAdminPanel ? <AdminRetailersPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/retailers', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/organizations" element={isAuthenticated ? (canViewAdminPanel ? <Suspense fallback={<div className="loading-screen" role="status">Loading organization management…</div>}><AdminOrganizationsPage onLogout={logoutUser} /></Suspense> : <Navigate to="/access-denied" state={{ from: '/admin/organizations', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/reports" element={isAuthenticated ? (canViewAdminPanel ? <AdminReportsPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/reports', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/signup-approvals" element={isAuthenticated ? (canViewAdminPanel ? <AdminSignupApprovalsPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/signup-approvals', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/users" element={isAuthenticated ? (canManageUsersList ? <AdminUsersPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/users', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/admin/audit-logs" element={isAuthenticated ? (canViewAdminPanel ? <AdminAuditLogsPage onLogout={logoutUser} /> : <Navigate to="/access-denied" state={{ from: '/admin/audit-logs', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/users-roles" element={isAuthenticated ? (canManageUsersList ? <UsersRolesPage /> : <Navigate to="/access-denied" state={{ from: '/users-roles', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/store-users" element={isAuthenticated ? (canManageUsersList ? <StoreUsersPage /> : <Navigate to="/access-denied" state={{ from: '/store-users', role }} replace />) : <Navigate to="/login" replace />} />
      <Route path="/access-denied" element={isAuthenticated ? <AccessDenied /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
    </>
  );
};

export default AppRoutes;
