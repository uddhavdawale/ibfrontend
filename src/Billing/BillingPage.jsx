import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import './BillingPage.css';
import logger from '../utils/logger';
import { API_ENDPOINTS, apiFetch, getCurrentUserProfile } from '../Config/api';
import { buildInvoicePdf } from '../utils/invoicePdf';
import {
  getInvoicePreviewCssVariables,
  getInvoiceTemplateClassName,
  readInvoiceAppearance,
} from '../modules/invoiceTemplates/invoiceTemplatePreferences';
import { INVOICE_PREVIEW_TEMPLATE_STYLES } from '../modules/invoiceTemplates/invoicePreviewTemplateStyles';
import { applyOfferToCart } from '../modules/offers/offerGeneratorUtils.js';
import { openWhatsAppChat } from '../utils/whatsapp';
import createSecureIdempotencyKey from '../utils/createSecureIdempotencyKey';
import {
  getCurrentShopProfile,
  getShopDisplayName,
  isValidIndianGstin,
  readStoredShopProfile,
  resolveIssuerStateCode,
  resolveInvoiceIssuerProfile,
} from '../modules/shopProfile/shopProfileService';
import {
  BILL_TYPES,
  INDIAN_GST_STATES,
  TAX_PRICE_MODES,
  buildTaxProfileForItem,
  getProductGstRate,
  getProductGstRateStatus,
  getProductHsnCode,
  isValidHsnCode,
  normalizeIndianGstState,
  roundCurrency,
} from '../modules/tax/gstConfig';
import {
  MAHARASHTRA_DISTRICTS,
  MAHARASHTRA_TALUKAS_BY_DISTRICT,
} from './maharashtraLocations';
import { canWriteBilling, getCurrentUserRole } from '../Security/storeRoles';
import {
  formatQuantityWithUnit,
  getApiErrorMessage,
  getInventoryUnit,
  getProductUnitConfiguration,
} from '../utils/pharmacyUnits';
import {
  findProductsByScannedCode,
  getProductCodes,
  normalizeBarcode,
} from '../modules/barcode/barcodeLookup';

const PAYMENT_SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PAYMENT_SCREENSHOT_SIZE = 5 * 1024 * 1024;
const ISSUER_STATE_CONFIGURATION_ERROR = 'Set the selected issuer’s state or configure a valid GSTIN before creating a GST invoice.';
const GSTIN_PLACEHOLDER = '27ABCDE1234F1Z5';
const getValidProfileGstin = (profile = {}) => {
  const records = [
    profile,
    profile.shop,
    profile.business,
    profile.taxRegistration,
    profile.gstRegistration,
    profile.data,
    profile.data?.shop,
    profile.data?.business,
  ].filter((record) => record && typeof record === 'object');
  return records
    .flatMap((record) => [
      record.gstin,
      record.gstNumber,
      record.gstinNumber,
      record.gstRegistrationNumber,
      record.taxRegistration?.gstin,
      record.gstRegistration?.gstin,
    ])
    .map((value) => String(value || '').trim().toUpperCase())
    .find((value) => value !== GSTIN_PLACEHOLDER && isValidIndianGstin(value)) || '';
};
const getInvoiceRecoveryStorageKey = () => {
  try {
    const user = JSON.parse(window.localStorage.getItem('user') || '{}');
    const tenantKey = user.tenantId
      ?? user.organizationId
      ?? user.tenant?.id
      ?? user.storeId
      ?? user.username
      ?? 'current';
    return `billing:invoice-recovery:${String(tenantKey).toLowerCase()}`;
  } catch {
    return 'billing:invoice-recovery:current';
  }
};
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));
const getAssignedOrganization = (profile = {}) => (
  profile.assignedOrganization
  || profile.organization
  || profile.tenant?.organization
  || profile.shop?.organization
  || profile.data?.organization
  || null
);
const getOrganizationAddress = (organization = {}) => String(
  (typeof organization.address === 'string' ? organization.address : [
    organization.address?.addressLine1,
    organization.address?.addressLine2,
    organization.address?.city,
    organization.address?.state,
    organization.address?.pincode || organization.address?.postalCode,
  ].filter(Boolean).join(', '))
  || [
    organization.addressLine1,
    organization.addressLine2,
    organization.city,
    organization.state,
    organization.pincode || organization.postalCode,
  ].filter(Boolean).join(', ')
).trim();
const getInvoiceIssuerProfile = (issuerType, profile = {}) => {
  if (issuerType !== 'ORGANIZATION') return profile;
  const organization = getAssignedOrganization(profile) || {};
  const name = String(organization.name || organization.organizationName || '').trim();
  const gstin = String(organization.gstin || organization.gstNumber || '').trim().toUpperCase();
  const address = getOrganizationAddress(organization);
  const state = String(organization.state || organization.stateName || organization.state_name || '').trim();
  const stateCode = String(organization.stateCode || organization.state_code || organization.gstStateCode || '').trim();
  const phone = String(organization.phone || organization.contactNumber || '').trim();
  const email = String(organization.email || organization.supportEmail || '').trim();
  return {
    ...profile,
    businessName: name,
    shopName: name,
    displayName: name,
    tenantName: name,
    gstin,
    gstNumber: gstin,
    state: state || stateCode,
    stateCode,
    address,
    phone,
    contactNumber: phone,
    email,
    supportEmail: email,
  };
};
const getGstConfigurationMessage = (product = {}) => {
  const status = getProductGstRateStatus(product);
  if (status === 'HSN_MISSING') return 'Add an HSN/SAC to this product';
  if (status === 'HSN_INVALID') return 'Correct this product HSN/SAC';
  if (status === 'RATE_NOT_FOUND') return 'No GST rate is mapped to this HSN/SAC';
  if (!isValidHsnCode(product.hsn)) return 'A valid HSN/SAC is required';
  if (getProductGstRate(product) === null) return 'A valid GST rate is required';
  return 'HSN-based GST rate is not resolved';
};
const normalizePaymentMethod = (method) => {
  const normalizedMethod = String(method || '').trim().toUpperCase();
  if (normalizedMethod.startsWith('UPI')) return 'UPI';
  if (normalizedMethod.includes('CARD')) return 'CARD';
  if (normalizedMethod.includes('CASH')) return 'CASH';
  if (normalizedMethod.includes('WALLET')) return 'WALLET';
  return 'OTHER';
};
const buildReceiptAddress = (customer = {}) => (
  [customer.address, customer.taluka, customer.district, customer.pincode]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(', ')
);
const formatMedicineDate = (value) => {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN');
};
const getInvoiceBatchDetails = (item = {}) => {
  const pharmacyBatchAllocations = Array.isArray(item.pharmacyBatchAllocations)
    ? item.pharmacyBatchAllocations
    : [];
  const details = pharmacyBatchAllocations.map((allocation) => {
    const batchNumber = String(
      allocation.batchNumber
      || allocation.batch?.batchNumber
      || (typeof allocation.batch === 'string' ? allocation.batch : '')
      || ''
    ).trim();
    const expiryDate = formatMedicineDate(allocation.expiryDate || allocation.batch?.expiryDate);
    const quantity = allocation.soldQuantity ?? allocation.quantity;
    const quantityUnit = allocation.quantityUnit || item.unit || item.inventoryUnit || 'unit';
    return [
      batchNumber && `Batch ${batchNumber}`,
      expiryDate && `Exp ${expiryDate}`,
      Number.isFinite(Number(quantity)) && Number(quantity) > 0 ? `Qty ${formatQuantityWithUnit(quantity, quantityUnit)}` : '',
    ].filter(Boolean).join(' · ');
  }).filter(Boolean);
  return details.join('; ');
};
const normalizeBillingProduct = (product) => {
  const sellingPrice = Number(product.price ?? product.sellingPrice ?? product.salePrice ?? product.unitPrice ?? 0) || 0;
  const mrpValue = Number(product.mrp ?? product.mrpAmount ?? product.maximumRetailPrice ?? product.maxRetailPrice ?? sellingPrice) || 0;

  return {
    ...product,
    id: product.id ?? product.productId,
    name: product.name || product.itemName || product.productName || '',
    sku: product.sku || product.code || '',
    barcode: product.barcode
      ?? product.barCode
      ?? product.barcodeValue
      ?? product.ean
      ?? product.ean8
      ?? product.ean13
      ?? product.upc
      ?? product.gtin
      ?? '',
    category: product.category || product.categoryName || product.group || 'default',
    price: sellingPrice,
    mrp: mrpValue,
    hsn: getProductHsnCode(product),
    gst: getProductGstRate(product),
    gstRate: getProductGstRate(product),
    gstRateStatus: getProductGstRateStatus(product),
    stock: Number(product.quantity ?? product.stock ?? product.ItemQty ?? product.qty ?? 0) || 0,
    salesCount: Number(product.salesCount ?? product.soldQty ?? product.purchaseCount ?? product.popularity ?? 0) || 0,
    ...getProductUnitConfiguration(product),
  };
};
const getBillingProductList = (payload) => (
  Array.isArray(payload?.content)
    ? payload.content
    : Array.isArray(payload?.page?.content)
      ? payload.page.content
      : Array.isArray(payload)
        ? payload
        : []
);

const parseWhatsAppRequestedItems = (requestText, products, ignoreAggregateStock = false) => {
  const segments = String(requestText || '')
    .split(/[\n,;]+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  return segments.flatMap((segment) => {
    const requestedText = segment.toLowerCase();
    const product = [...products]
      .filter((item) => item?.name)
      .sort((a, b) => b.name.length - a.name.length)
      .find((item) => requestedText.includes(String(item.name).toLowerCase()) || (
        item.sku && requestedText.includes(String(item.sku).toLowerCase())
      ));
    if (!product) return [];

    const leadingQuantity = segment.match(/^\s*(\d+(?:\.\d+)?)\s*(?:x\b|\*\s*|kg\b|ltr\b|litre\b|pcs\b|piece\b|pack\b)?/i);
    const trailingQuantity = segment.match(/(?:x|\*)\s*(\d+(?:\.\d+)?)\s*$/i);
    const requestedQuantity = Number(leadingQuantity?.[1] || trailingQuantity?.[1] || 1);
    const quantity = ignoreAggregateStock
      ? Math.max(1, requestedQuantity)
      : Math.max(1, Math.min(requestedQuantity, Number(product.stock || 1) || 1));
    return [{ ...product, qty: quantity }];
  }).reduce((cart, item) => {
    const existing = cart.find((entry) => String(entry.id) === String(item.id));
    if (existing) {
      existing.qty = ignoreAggregateStock
        ? existing.qty + item.qty
        : Math.min(existing.qty + item.qty, Number(item.stock || existing.qty) || existing.qty);
    }
    else cart.push(item);
    return cart;
  }, []);
};

const LocationComboBox = ({ id, label, value, options, placeholder, onChange, disabled = false }) => {
  const [isOpen, setIsOpen] = useState(false);
  const filteredOptions = options.filter((option) => (
    option.toLowerCase().includes(String(value || '').trim().toLowerCase())
  ));

  const selectOption = (option) => {
    onChange(option);
    setIsOpen(false);
  };

  return (
    <div className="customer-location-control">
      <label htmlFor={id}>{label} (optional)</label>
      <div
        className="customer-location-combobox"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
        }}
      >
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={isOpen ? `${id}-options` : undefined}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setIsOpen(true);
            } else if (event.key === 'Escape') {
              setIsOpen(false);
            } else if (event.key === 'Enter' && isOpen && filteredOptions.length > 0) {
              event.preventDefault();
              selectOption(filteredOptions[0]);
            }
          }}
          className="input-field"
          disabled={disabled}
        />
        <button
          type="button"
          className="customer-location-toggle"
          aria-label={`Show ${label.toLowerCase()} options`}
          aria-expanded={isOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setIsOpen((current) => !current)}
          disabled={disabled || options.length === 0}
        >
          <span aria-hidden="true">▾</span>
        </button>
        {isOpen && filteredOptions.length > 0 && (
          <div id={`${id}-options`} className="customer-location-options" role="listbox">
            {filteredOptions.map((option) => (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={value === option}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option)}
              >
                {option}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const BillingPage = ({
  pharmacyInventoryEnabled = false,
  offerToApply = null,
  onOfferApplied,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const consumedOrderDraftRef = useRef('');
  const consumedOfferRef = useRef(null);
  
  // POS State
  const [cart, setCart] = useState([]);
  const cartStateRef = useRef(cart);
  const setCartWithRef = (nextCartOrUpdater) => {
    const nextCart = typeof nextCartOrUpdater === 'function'
      ? nextCartOrUpdater(cartStateRef.current)
      : nextCartOrUpdater;
    cartStateRef.current = nextCart;
    setCart(nextCart);
  };
  const [quantityDrafts, setQuantityDrafts] = useState({});
  const [cartPriceDrafts, setCartPriceDrafts] = useState({});
  const [cartNotice, setCartNotice] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoCodeError, setPromoCodeError] = useState('');
  const [promoCodeApplying, setPromoCodeApplying] = useState(false);
  const promoCodeInputRef = useRef(null);
  const [latestAddedProductId, setLatestAddedProductId] = useState(null);
  const cartItemsRef = useRef(null);
  const cartItemRefs = useRef(new Map());
  const [customer, setCustomer] = useState({
    name: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    state: '',
    district: '',
    taluka: '',
    pincode: '',
  });
  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [customerSelectionLocked, setCustomerSelectionLocked] = useState(false);
  const [searchProduct, setSearchProduct] = useState('');
  const [isScannerTestMode, setIsScannerTestMode] = useState(false);
  const [scannerTestNotice, setScannerTestNotice] = useState('');
  const [isBarcodeLookupActive, setIsBarcodeLookupActive] = useState(false);
  const productSearchInputRef = useRef(null);
  const barcodeLookupInProgressRef = useRef(false);
  const barcodeLookupQueueRef = useRef([]);
  const barcodeProductCacheRef = useRef(new Map());
  const [invoiceNo, setInvoiceNo] = useState('INV-001');
  const [invoiceRecoveryInvoiceNo, setInvoiceRecoveryInvoiceNo] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem(getInvoiceRecoveryStorageKey()) || '';
    } catch {
      return '';
    }
  });
  const [isSubmittingInvoice, setIsSubmittingInvoice] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [paymentStatus, setPaymentStatus] = useState('pending');
  const [resolvingIssuerProfile, setResolvingIssuerProfile] = useState(false);
  const [billType, setBillType] = useState(() => (
    getValidProfileGstin(readStoredShopProfile()) ? BILL_TYPES.GST : BILL_TYPES.NON_GST
  ));
  const [taxPriceMode, setTaxPriceMode] = useState(TAX_PRICE_MODES.EXCLUSIVE);
  const [issuerType, setIssuerType] = useState('STORE');
  const [paymentDialog, setPaymentDialog] = useState({ open: false, step: 'payment-check' });
  const [paymentDialogError, setPaymentDialogError] = useState('');
  const [partialPaymentAmount, setPartialPaymentAmount] = useState('');
  const [paymentScreenshot, setPaymentScreenshot] = useState(null);
  const [paymentScreenshotPreview, setPaymentScreenshotPreview] = useState('');
  const [paymentScreenshotError, setPaymentScreenshotError] = useState('');
  const paymentScreenshotInputRef = useRef(null);
  const invoiceSubmissionInProgressRef = useRef(false);
  const invoiceIdempotencyRef = useRef(null);
  const markInvoiceRecoveryRequired = (generatedInvoiceNumber) => {
    const recoveryNumber = String(generatedInvoiceNumber || 'unknown');
    setInvoiceRecoveryInvoiceNo(recoveryNumber);
    try {
      window.sessionStorage.setItem(getInvoiceRecoveryStorageKey(), recoveryNumber);
    } catch (error) {
      logger.warn('Invoice recovery guard could not be persisted for this tab', error);
    }
  };
  const clearInvoiceRecoveryRequired = () => {
    setInvoiceRecoveryInvoiceNo('');
    try {
      window.sessionStorage.removeItem(getInvoiceRecoveryStorageKey());
    } catch (error) {
      logger.warn('Invoice recovery guard could not be cleared for this tab', error);
    }
  };
  
  // Dynamic Products
  const [products, setProducts] = useState([]);
  const [serverProductResults, setServerProductResults] = useState([]);
  const [productSearchLoading, setProductSearchLoading] = useState(false);
  const [productSearchError, setProductSearchError] = useState('');
  const [productLoadError, setProductLoadError] = useState('');
  const [shopProfile, setShopProfile] = useState(() => readStoredShopProfile());
  const [issuerProfileReady, setIssuerProfileReady] = useState(false);
  const [gstRegistrationReady, setGstRegistrationReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState(() => getCurrentUserRole());
  const shopDisplayName = getShopDisplayName(shopProfile);
  const isBillingWritable = canWriteBilling(role);
  const assignedOrganization = getAssignedOrganization(shopProfile) || {};
  const hasStoreGstRegistration = gstRegistrationReady && Boolean(getValidProfileGstin(shopProfile));
  const assignedOrganizationId = assignedOrganization.id ?? assignedOrganization.organizationId;
  const hasAssignedOrganization = Boolean(String(assignedOrganizationId ?? '').trim());
  const assignedOrganizationName = String(
    assignedOrganization.name || assignedOrganization.organizationName || ''
  ).trim();
  const assignedOrganizationGstin = String(
    assignedOrganization.gstin || assignedOrganization.gstNumber || ''
  ).trim().toUpperCase();
  const assignedOrganizationAddress = getOrganizationAddress(assignedOrganization);
  const canIssueOrganizationGstInvoice = Boolean(
    issuerProfileReady
    && hasAssignedOrganization
    && assignedOrganizationName
    && isValidIndianGstin(assignedOrganizationGstin)
    && assignedOrganizationAddress
  );
  const canIssueOrganizationInvoice = Boolean(
    issuerProfileReady && hasAssignedOrganization && assignedOrganizationName
  );
  const currentInvoiceIssuerProfile = getInvoiceIssuerProfile(issuerType, shopProfile);
  const issuerStateCode = resolveIssuerStateCode(currentInvoiceIssuerProfile);
  const placeOfSupplyState = normalizeIndianGstState(customer.state);
  const isInterStateSupply = Boolean(
    issuerStateCode && placeOfSupplyState && issuerStateCode !== placeOfSupplyState
  );
  const resolveIssuerProfileBeforeGstInvoice = async () => {
    let activeShopProfile = shopProfile;
    let selectedIssuerProfile = getInvoiceIssuerProfile(issuerType, activeShopProfile);
    let stateCode = resolveIssuerStateCode(selectedIssuerProfile);
    if (stateCode) return { issuerProfile: selectedIssuerProfile, stateCode };

    try {
      activeShopProfile = await getCurrentShopProfile(true, false);
      setShopProfile(activeShopProfile);
      setIssuerProfileReady(true);
      selectedIssuerProfile = getInvoiceIssuerProfile(issuerType, activeShopProfile);
      stateCode = resolveIssuerStateCode(selectedIssuerProfile);
    } catch (error) {
      logger.warn('Unable to refresh selected issuer profile before GST invoice', error);
    }

    if (!stateCode && issuerType === 'STORE') {
      try {
        const userProfile = await getCurrentUserProfile();
        const userGstin = getValidProfileGstin(userProfile);
        if (userGstin) {
          const resolvedGstin = getValidProfileGstin(activeShopProfile) || userGstin;
          activeShopProfile = {
            ...activeShopProfile,
            gstin: resolvedGstin,
            gstNumber: resolvedGstin,
          };
          setShopProfile(activeShopProfile);
          selectedIssuerProfile = getInvoiceIssuerProfile(issuerType, activeShopProfile);
          stateCode = resolveIssuerStateCode(selectedIssuerProfile);
        }
      } catch (error) {
        logger.warn('Unable to resolve store GSTIN from the authenticated retailer profile', error);
      }
    }

    return { issuerProfile: selectedIssuerProfile, stateCode };
  };

  useEffect(() => {
    if (!paymentScreenshot) {
      setPaymentScreenshotPreview('');
      return undefined;
    }

    const previewUrl = URL.createObjectURL(paymentScreenshot);
    setPaymentScreenshotPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [paymentScreenshot]);
  
  const refreshProducts = useCallback(async () => {
    setProductLoadError('');
    try {
      const productEndpoints = pharmacyInventoryEnabled
        ? [API_ENDPOINTS.billingProductsPage(0, 100)]
        : [
          API_ENDPOINTS.billingProductsPage(0, 100),
          API_ENDPOINTS.productsWithSize(100),
          API_ENDPOINTS.products,
        ];

      let data = null;
      let response = null;

      for (const endpoint of productEndpoints) {
        response = await apiFetch(endpoint);
        if (!response.ok) {
          if (response.status === 401 || response.status === 403 || pharmacyInventoryEnabled) {
            const payload = await response.json().catch(() => ({}));
            throw new Error(getApiErrorMessage(
              response.status,
              payload?.message || payload?.error || payload?.data?.message,
              `Products could not be loaded (${response.status}).`,
            ));
          }
          continue;
        }
        data = await response.json();
        break;
      }

      if (!data || !response?.ok) throw new Error(`Products could not be loaded (${response?.status || 500}).`);

      const productsWithGst = getBillingProductList(data).map(normalizeBillingProduct);
      setProducts(productsWithGst);
    } catch (error) {
      logger.error('Billing product fetch failed', error);
      setProducts([]);
      setProductLoadError(error.message || 'Products and their HSN-based GST rates could not be loaded. Check your connection and retry.');
    }
  }, [pharmacyInventoryEnabled]);

  // Fetch products
  useEffect(() => {
    setRole(getCurrentUserRole());

    let active = true;

    const loadIssuerProfile = async () => {
      let profile;
      let verifiedShopProfile = false;
      try {
        profile = await getCurrentShopProfile(true, false);
        verifiedShopProfile = true;
      } catch {
        profile = readStoredShopProfile();
      }

      let storeGstin = getValidProfileGstin(profile);
      if (!storeGstin) {
        try {
          const userProfile = await getCurrentUserProfile();
          storeGstin = getValidProfileGstin(userProfile);
        } catch (error) {
          logger.warn('Unable to verify the retailer GSTIN from the authenticated profile', error);
        }
      }

      if (storeGstin) {
        profile = { ...profile, gstin: storeGstin, gstNumber: storeGstin };
      }
      if (!active) return;

      setShopProfile(profile);
      setIssuerProfileReady(verifiedShopProfile);
      setGstRegistrationReady(true);
      setBillType(storeGstin ? BILL_TYPES.GST : BILL_TYPES.NON_GST);
    };

    loadIssuerProfile();

    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    refreshProducts().finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [refreshProducts]);

  useEffect(() => {
    const query = searchProduct.trim();
    if (pharmacyInventoryEnabled || query.length < 2) {
      setServerProductResults([]);
      setProductSearchLoading(false);
      setProductSearchError('');
      return undefined;
    }

    let active = true;
    setProductSearchLoading(true);
    setProductSearchError('');
    const timeoutId = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ page: '0', size: '30', search: query });
        const response = await apiFetch(`${API_ENDPOINTS.products}?${params}`);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || payload?.error || `Product search failed (${response.status}).`);
        }
        if (!active) return;
        setServerProductResults(getBillingProductList(payload).map(normalizeBillingProduct));
      } catch (error) {
        if (active) {
          setServerProductResults([]);
          setProductSearchError(error.message || 'Could not search the full product catalog. Try again.');
          logger.warn('Billing product search failed', error);
        }
      } finally {
        if (active) setProductSearchLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [searchProduct, pharmacyInventoryEnabled]);
  
  // Filtered products - prioritize the most active / popular items at the top of billing catalog
  const getProductPriority = (product) => {
    const salesValue = Number(product.salesCount ?? product.soldQty ?? product.purchaseCount ?? product.popularity ?? 0) || 0;
    const stockValue = Number(product.stock ?? product.quantity ?? 0) || 0;
    return Math.max(salesValue, stockValue);
  };

  const normalizedProductSearch = searchProduct.trim().toLowerCase();
  const normalizedBarcodeSearch = normalizeBarcode(searchProduct.trim());
  const localFilteredProducts = products.filter(p =>
      p.name.toLowerCase().includes(normalizedProductSearch) ||
      getProductCodes(p).some((code) => code.includes(normalizedBarcodeSearch))
  );
  const filteredProductMap = new Map(
    [...localFilteredProducts, ...serverProductResults.filter((product) => (
      product.name.toLowerCase().includes(normalizedProductSearch)
      || getProductCodes(product).some((code) => code.includes(normalizedBarcodeSearch))
    ))].map((product) => [String(product.id), product]),
  );
  const filteredProducts = [...filteredProductMap.values()]
    .sort((a, b) => {
      const aValue = getProductPriority(a);
      const bValue = getProductPriority(b);
      return bValue - aValue || b.price - a.price || a.name.localeCompare(b.name);
    });

  useEffect(() => {
    const query = String(customer.name || '').trim();
    if (!query) {
      setCustomerSuggestions([]);
      setCustomerSelectionLocked(false);
      return;
    }

    if (customerSelectionLocked) {
      setCustomerSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      try {
        const customerEndpoints = [
          API_ENDPOINTS.customerProfilesSearch(query),
          API_ENDPOINTS.customerSearch(query),
        ];

        const responses = await Promise.all(
          customerEndpoints.map(async (endpoint) => {
            try {
              const response = await apiFetch(endpoint, { signal: controller.signal });
              if (!response.ok) return [];
              const payload = await response.json();
              return toCustomerArray(payload);
            } catch {
              return [];
            }
          })
        );

        if (controller.signal.aborted) return;

        const matches = responses.flat().reduce((acc, entry) => {
          const matchName = String(entry?.customerName || entry?.name || entry?.customer || '').trim();
          const matchPhone = String(entry?.phone || entry?.mobile || entry?.contactNumber || '').trim();
          const matchEmail = String(entry?.email || '').trim();
          const matchState = String(entry?.placeOfSupplyState || entry?.state || entry?.stateName || '').trim();
          const matchGstin = String(entry?.gstNumber || entry?.gstin || entry?.gst || '').trim().toUpperCase();
          if (!matchName && !matchPhone) return acc;
          const key = `${matchName || 'Unknown'}|${matchPhone || ''}`;
          if (acc.some((item) => item.key === key)) return acc;
          acc.push({
            key,
            name: matchName || 'Unknown customer',
            phone: matchPhone,
            email: matchEmail,
            gstin: matchGstin,
            state: matchState,
          });
          return acc;
        }, []);

        setCustomerSuggestions(matches.slice(0, 6));
      } catch {
        setCustomerSuggestions([]);
      }
    }, 2000);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [customer.name, customer.phone, customerSelectionLocked]);
  
  // Cart totals
  const getItemTaxSummary = (item, quantity = 1) => buildTaxProfileForItem({
    ...item,
    price: Number(item.price || 0) * quantity,
    category: item.category || 'default',
    gst: getProductGstRate(item) ?? 0,
  }, billType, taxPriceMode, isInterStateSupply ? 'inter-state' : 'intra-state');
  const hasValidGstConfiguration = (item) => (
    getProductGstRateStatus(item) === 'RESOLVED'
    && isValidHsnCode(item.hsn)
    && getProductGstRate(item) !== null
  );
  const itemsMissingGstConfiguration = billType === BILL_TYPES.GST
    ? cart.filter((item) => !hasValidGstConfiguration(item))
    : [];
  const missingPlaceOfSupplyState = billType === BILL_TYPES.GST && !placeOfSupplyState;
  const missingIssuerState = billType === BILL_TYPES.GST && !issuerStateCode;
  const missingStoreGstRegistration = billType === BILL_TYPES.GST && !hasStoreGstRegistration;
  const gstInvoiceValidationErrors = billType !== BILL_TYPES.GST
    ? []
    : [
      missingStoreGstRegistration && 'GST invoices require a valid GSTIN registered to this store.',
      customer.gstin?.trim() && !isValidIndianGstin(customer.gstin.trim().toUpperCase())
        && 'Enter a valid buyer GSTIN or leave the field blank for an unregistered buyer.',
      ...itemsMissingGstConfiguration.map((item) => `${item.name}: ${getGstConfigurationMessage(item)}.`),
      missingPlaceOfSupplyState && 'Select the buyer’s place-of-supply state.',
      missingIssuerState && ISSUER_STATE_CONFIGURATION_ERROR,
    ].filter(Boolean);
  const isGstBill = billType === BILL_TYPES.GST;
  const subtotal = roundCurrency(cart.reduce((sum, item) => sum + getItemTaxSummary(item, item.qty).taxableAmount, 0));
  const gstAmount = roundCurrency(cart.reduce((sum, item) => sum + getItemTaxSummary(item, item.qty).taxAmount, 0));
  const grandTotal = roundCurrency(cart.reduce((sum, item) => sum + getItemTaxSummary(item, item.qty).itemTotal, 0));
  const cartQuantity = cart.reduce((sum, item) => sum + item.qty, 0);
  const gstSummaryLabel = billType === BILL_TYPES.NON_GST
    ? 'GST (0%)'
    : taxPriceMode === TAX_PRICE_MODES.INCLUSIVE
      ? `${isInterStateSupply ? 'IGST' : 'GST'} included`
      : `${isInterStateSupply ? 'IGST' : 'GST'} (${cart.length > 0 ? `${((gstAmount / Math.max(subtotal, 1)) * 100).toFixed(1)}%` : '0%'})`;

  useEffect(() => {
    if (!cartNotice) return undefined;
    const timeoutId = window.setTimeout(() => setCartNotice(''), 1800);
    return () => window.clearTimeout(timeoutId);
  }, [cartNotice]);

  useEffect(() => {
    if (latestAddedProductId === null) return;
    if (cartItemsRef.current) {
      cartItemRefs.current.get(latestAddedProductId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    setLatestAddedProductId(null);
  }, [cart, latestAddedProductId]);
  
  // Add to cart
  const addToCart = (product) => {
    if (!isBillingWritable || isScannerTestMode) return;
    if (!pharmacyInventoryEnabled && product.stock <= 0) {
      alert(`${product.name} - Out of stock!`);
      return;
    }
    const currentCart = cartStateRef.current;
    const existing = currentCart.find(item => item.id === product.id);
    if (existing) {
      if (!pharmacyInventoryEnabled && existing.qty >= product.stock) {
        alert('Stock limit reached!');
        return;
      }
      setCartWithRef(currentCart => currentCart.map(item =>
        item.id === product.id ? { ...item, qty: item.qty + 1 } : item
      ));
    } else {
      setCartWithRef([...currentCart, { ...product, qty: 1 }]);
    }
    setCartNotice(`${product.name} added to cart`);
    setLatestAddedProductId(product.id);
  };

  const processScannedBarcode = async (scannedCode) => {
    const cachedProduct = barcodeProductCacheRef.current.get(scannedCode);
    const localMatches = cachedProduct
      ? [cachedProduct]
      : findProductsByScannedCode(products, scannedCode);

    if (localMatches.length > 1) {
      const notice = 'The scanner sent a code, but it matches multiple products. Correct the product codes before billing.';
      if (isScannerTestMode) setScannerTestNotice(`${notice} The cart was not changed.`);
      else setCartNotice(notice);
      return;
    }
    if (localMatches.length === 1) {
      if (isScannerTestMode) {
        setScannerTestNotice(`Scan received: ${localMatches[0].name} was found. The cart was not changed.`);
      } else {
        addToCart(localMatches[0]);
      }
      if (normalizeBarcode(productSearchInputRef.current?.value) === scannedCode) {
        setSearchProduct('');
      }
      return;
    }

    try {
      const query = new URLSearchParams({
        page: '0',
        size: '20',
        search: scannedCode,
      });
      const response = await apiFetch(`${API_ENDPOINTS.products}?${query}`);
      if (!response.ok) {
        throw new Error(`Barcode lookup failed (${response.status})`);
      }

      const payload = await response.json();
      const matches = findProductsByScannedCode(
        getBillingProductList(payload).map(normalizeBillingProduct),
        scannedCode,
      );

      if (matches.length > 1) {
        const notice = 'The scanner sent a code, but it matches multiple products. Correct the product codes before billing.';
        if (isScannerTestMode) setScannerTestNotice(`${notice} The cart was not changed.`);
        else setCartNotice(notice);
      } else if (matches.length === 1) {
        const [product] = matches;
        barcodeProductCacheRef.current.set(scannedCode, product);
        setProducts((currentProducts) => (
          currentProducts.some((currentProduct) => String(currentProduct.id) === String(product.id))
            ? currentProducts
            : [...currentProducts, product]
        ));
        if (isScannerTestMode) {
          setScannerTestNotice(`Scan received: ${product.name} was found. The cart was not changed.`);
        } else {
          addToCart(product);
        }
        if (normalizeBarcode(productSearchInputRef.current?.value) === scannedCode) {
          setSearchProduct('');
        }
      } else {
        if (isScannerTestMode) {
          setScannerTestNotice('Scanner input received, but no matching product was found in this store. The cart was not changed.');
        } else {
          setCartNotice('No product matches this barcode. Check the code or product setup and try again.');
        }
      }
    } catch (error) {
      logger.warn('Barcode product lookup failed', error);
      if (isScannerTestMode) {
        setScannerTestNotice('Scanner input received, but the product lookup failed. Check your connection; the cart was not changed.');
      } else {
        setCartNotice('Could not look up this barcode. Check your connection and scan again.');
      }
    }
  };

  const handleProductSearchKeyDown = async (event) => {
    if (event.key !== 'Enter' || !isBillingWritable) return;

    const scannedCode = normalizeBarcode(searchProduct);
    if (!scannedCode) return;

    event.preventDefault();
    if (barcodeLookupInProgressRef.current) {
      barcodeLookupQueueRef.current.push(scannedCode);
      setCartNotice('Barcode queued. It will be added after the current lookup.');
      return;
    }

    barcodeLookupInProgressRef.current = true;
    setIsBarcodeLookupActive(true);
    try {
      let nextCode = scannedCode;
      while (nextCode) {
        await processScannedBarcode(nextCode);
        nextCode = barcodeLookupQueueRef.current.shift() || '';
      }
    } finally {
      barcodeLookupInProgressRef.current = false;
      setIsBarcodeLookupActive(false);
    }
  };

  const toggleScannerTestMode = () => {
    const nextMode = !isScannerTestMode;
    setIsScannerTestMode(nextMode);
    setScannerTestNotice(nextMode
      ? 'Test mode is on. Scan a product; it will not be added to the cart.'
      : '');
    if (nextMode) {
      setSearchProduct('');
      productSearchInputRef.current?.focus();
    }
  };

  useEffect(() => {
    const orderDraft = location.state?.whatsappOrder || location.state?.repeatedOrder;
    if (!orderDraft || products.length === 0 || !isBillingWritable) return;

    const draftKey = JSON.stringify(orderDraft);
    if (consumedOrderDraftRef.current === draftKey) return;
    consumedOrderDraftRef.current = draftKey;

    const draftCustomer = orderDraft.customer || {};
    setCustomer({
      name: draftCustomer.name || '',
      phone: draftCustomer.phone || '',
      email: draftCustomer.email || '',
      gstin: draftCustomer.gstin || draftCustomer.customerGstin || '',
      address: draftCustomer.address || draftCustomer.receiptAddress || '',
      state: normalizeIndianGstState(draftCustomer.state || draftCustomer.placeOfSupplyState),
      district: draftCustomer.district || '',
      taluka: draftCustomer.taluka || '',
      pincode: draftCustomer.pincode || '',
    });

    let matchedItems = [];
    if (location.state?.repeatedOrder) {
      matchedItems = (orderDraft.items || []).flatMap((requested) => {
        const matched = products.find((product) => (
          (requested.sku && String(product.sku).toLowerCase() === String(requested.sku).toLowerCase())
          || String(product.name).toLowerCase() === String(requested.name).toLowerCase()
        ));
        if (!matched || (!pharmacyInventoryEnabled && Number(matched.stock || 0) <= 0)) return [];
        return [{
          ...matched,
          qty: pharmacyInventoryEnabled
            ? Math.max(1, Number(requested.qty || 1))
            : Math.min(Number(requested.qty || 1), Number(matched.stock || 1)),
        }];
      });
    } else {
      matchedItems = parseWhatsAppRequestedItems(orderDraft.requestText, products, pharmacyInventoryEnabled);
    }

    setCartWithRef(matchedItems);
    setCartNotice(matchedItems.length
      ? `${matchedItems.length} WhatsApp/repeat order item${matchedItems.length === 1 ? '' : 's'} loaded`
      : 'Order loaded; select matching products from the catalog');
  }, [location.state, products, isBillingWritable, pharmacyInventoryEnabled]);

  const applyPromoCode = useCallback(async (requestedCode) => {
    const code = String(requestedCode || '').trim().toUpperCase();
    if (!code) {
      setPromoCodeError('Enter a promo code.');
      return false;
    }
    if (!isBillingWritable) {
      setPromoCodeError('Your role cannot apply promo codes to a bill.');
      return false;
    }
    const existingCode = cartStateRef.current
      .find((item) => item.appliedOffer?.promoCode)?.appliedOffer?.promoCode;
    if (existingCode && existingCode !== code) {
      setPromoCodeError('Remove the current offer before applying a different promo code.');
      return false;
    }

    setPromoCodeApplying(true);
    setPromoCodeError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.offerValidate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.detail || payload?.error || `Promo code could not be validated (${response.status}).`);
      }
      const offer = payload?.data || payload;
      let offeredProduct = products.find((product) => String(product.id) === String(offer.productId));
      if (!offeredProduct) {
        if (offer.productId == null) {
          throw new Error('This promo code is missing its eligible product. Ask the store to check the offer.');
        }
        const productResponse = await apiFetch(API_ENDPOINTS.productById(offer.productId));
        const productPayload = await productResponse.json().catch(() => ({}));
        if (!productResponse.ok) {
          throw new Error(productPayload?.message || productPayload?.error || 'The promo product could not be loaded. Refresh products and try again.');
        }
        offeredProduct = normalizeBillingProduct(
          productPayload?.data || productPayload?.product || productPayload,
        );
        if (String(offeredProduct.id) !== String(offer.productId)) {
          throw new Error('The promo product could not be matched to this store’s catalog. Refresh products and try again.');
        }
        setProducts((currentProducts) => (
          currentProducts.some((product) => String(product.id) === String(offeredProduct.id))
            ? currentProducts
            : [...currentProducts, offeredProduct]
        ));
      }
      const result = applyOfferToCart(
        cartStateRef.current,
        offeredProduct,
        { ...offer, promoCode: offer.code },
        { allowOutOfStock: pharmacyInventoryEnabled },
      );
      if (!result.success) throw new Error(result.error);

      setCartWithRef(result.cart);
      setCartPriceDrafts((drafts) => {
        const nextDrafts = { ...drafts };
        delete nextDrafts[offeredProduct.id];
        return nextDrafts;
      });
      setLatestAddedProductId(offeredProduct.id);
      setPromoCodeInput(offer.code);
      setPromoCodeError('');
      setCartNotice(`${result.message} The code will be checked again when the invoice is saved.`);
      return true;
    } catch (validationError) {
      setPromoCodeError(validationError.message || 'Promo code could not be applied.');
      return false;
    } finally {
      setPromoCodeApplying(false);
    }
  }, [isBillingWritable, products, pharmacyInventoryEnabled]);

  useEffect(() => {
    if (!offerToApply || loading || consumedOfferRef.current === offerToApply) return;
    consumedOfferRef.current = offerToApply;

    if (!isBillingWritable) {
      setCartNotice('Your role cannot apply offers to a bill.');
      onOfferApplied?.();
      return;
    }

    applyPromoCode(offerToApply.promoCode || offerToApply.code)
      .finally(() => onOfferApplied?.());
  }, [offerToApply, loading, isBillingWritable, applyPromoCode, onOfferApplied]);
  
  // Update quantity
  const updateQty = (id, qty) => {
    if (!isBillingWritable) return;
    if (qty <= 0) {
      removeFromCart(id);
      return;
    }
    const productStock = products.find(p => p.id === id)?.stock || 0;
    if (!pharmacyInventoryEnabled && qty > productStock) {
      alert('Stock exceeded!');
      return;
    }
    setCartWithRef(currentCart => currentCart.map(item =>
      item.id === id ? { ...item, qty } : item
    ));
  };

  const commitQuantity = (id, value) => {
    setQuantityDrafts(currentDrafts => {
      const nextDrafts = { ...currentDrafts };
      delete nextDrafts[id];
      return nextDrafts;
    });

    if (value.trim() === '') return;
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 0) return;
    updateQty(id, quantity);
  };

  const commitCartPrice = (productId, value) => {
    if (!isBillingWritable) return;
    const price = Number(value);
    if (!Number.isFinite(price) || price <= 0) {
      setCartPriceDrafts((drafts) => {
        const nextDrafts = { ...drafts };
        delete nextDrafts[productId];
        return nextDrafts;
      });
      setCartNotice('Enter a valid cart amount greater than zero.');
      return;
    }
    const roundedPrice = roundCurrency(price);
    setCartPriceDrafts((drafts) => {
      const nextDrafts = { ...drafts };
      delete nextDrafts[productId];
      return nextDrafts;
    });
    const removingPromo = cartStateRef.current.some(
      (item) => item.id === productId && item.appliedOffer?.promoCode,
    );
    setCartWithRef((currentCart) => currentCart.map((item) => {
      if (item.id !== productId) return item;
      const updatedItem = { ...item, price: roundedPrice };
      delete updatedItem.appliedOffer;
      return updatedItem;
    }));
    if (removingPromo) setPromoCodeInput('');
  };

  const removeAppliedOffer = (productId) => {
    if (!isBillingWritable) return;
    setCartWithRef((currentCart) => currentCart.map((item) => {
      if (item.id !== productId || !item.appliedOffer) return item;
      const { appliedOffer, ...product } = item;
      return { ...product, price: appliedOffer.originalPrice };
    }));
    setCartPriceDrafts((drafts) => {
      const nextDrafts = { ...drafts };
      delete nextDrafts[productId];
      return nextDrafts;
    });
    setCartNotice('Offer removed and the original unit price restored.');
    setPromoCodeInput('');
    setPromoCodeError('');
  };
  
  const removeFromCart = (id) => {
    if (!isBillingWritable) return;
    if (cartStateRef.current.some((item) => item.id === id && item.appliedOffer?.promoCode)) {
      setPromoCodeInput('');
      setPromoCodeError('');
    }
    setCartWithRef(currentCart => currentCart.filter(item => item.id !== id));
    setCartPriceDrafts((drafts) => {
      const nextDrafts = { ...drafts };
      delete nextDrafts[id];
      return nextDrafts;
    });
  };
  
  // ✅ FIXED: Invoice number generation
  const generateInvoiceNo = () => {
    const num = parseInt(invoiceNo.split('-')[1]) || 1;
    return `INV-${(num + 1).toString().padStart(3, '0')}`;
  };
  
  const formatMoney = (value) => {
    const numericValue = Number(value || 0);
    return numericValue.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const normalizeDigits = (value) => String(value || '').replace(/\D/g, '');
  const normalizeCustomerPhone = (value) => {
    const digits = normalizeDigits(value).replace(/^0+/, '');
    return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  };

  const toCustomerArray = (payload) => {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];
    if (Array.isArray(payload.customers)) return payload.customers;
    if (Array.isArray(payload.content)) return payload.content;
    if (Array.isArray(payload.items)) return payload.items;
    if (Array.isArray(payload.results)) return payload.results;
    if (Array.isArray(payload.data)) return payload.data;
    if (payload.data && typeof payload.data === 'object') {
      if (Array.isArray(payload.data.customers)) return payload.data.customers;
      if (Array.isArray(payload.data.content)) return payload.data.content;
      if (Array.isArray(payload.data.items)) return payload.data.items;
      return toCustomerArray(payload.data);
    }
    if (payload.customer && typeof payload.customer === 'object') return toCustomerArray(payload.customer);
    return [payload];
  };

  const readCustomerDueBalance = (source) => {
    const amount = Number(
      source?.dueBalance ??
      source?.outstandingBalance ??
      source?.balanceDue ??
      source?.pendingAmount ??
      source?.pendingBalance ??
      source?.currentBalance ??
      source?.amountDue ??
      source?.totalDue ??
      source?.customerBalance ??
      source?.customerDue ??
      source?.balance ??
      source?.receivable ??
      source?.outstanding ??
      0
    );
    return Number.isFinite(amount) ? Math.max(amount, 0) : 0;
  };

  const resolveCustomerPreviousBalance = async () => {
    const customerPhoneDigits = normalizeCustomerPhone(customer.phone);
    const customerName = String(customer.name || '').trim().toLowerCase();

    if (!customerPhoneDigits && !customerName) return { profileId: null, balance: 0 };

    const endpoint = customerPhoneDigits
      ? API_ENDPOINTS.customerProfileByPhone(String(customer.phone || '').trim())
      : API_ENDPOINTS.customerProfilesSearch(customer.name);
    try {
      const response = await apiFetch(endpoint);
      if (response.status === 404) return { profileId: null, balance: 0 };
      if (!response.ok) {
        throw new Error("Unable to verify the customer's existing balance. Please try again.");
      }
      const customers = toCustomerArray(await response.json());
      const matches = customers.filter((entry) => {
        if (customerPhoneDigits) {
          return normalizeCustomerPhone(entry?.phone || entry?.mobile || entry?.contactNumber) === customerPhoneDigits;
        }
        const entryName = String(entry?.customerName || entry?.name || entry?.customer || '').trim().toLowerCase();
        return entryName === customerName;
      });
      if (matches.length !== 1) return { profileId: null, balance: 0 };

      return {
        profileId: matches[0].id ?? matches[0].profileId ?? null,
        balance: readCustomerDueBalance(matches[0]),
      };
    } catch (error) {
      logger.warn('Customer balance lookup failed during invoice creation', {
        error: error.message || String(error),
      });
      throw new Error("Unable to verify the customer's existing balance. Please try again.");
    }
  };

  const calculateInvoiceTotals = (items) => {
    const subtotal = items.reduce((sum, item) => sum + (Number(item.price || 0) * Number(item.qty || 0)), 0);
    const gst = items.reduce((sum, item) => {
      const amount = Number(item.price || 0) * Number(item.qty || 0);
      return sum + (amount * Number(item.gst || 0)) / 100;
    }, 0);
    const grandTotal = subtotal + gst;

    return { subtotal, gst, grandTotal };
  };

  const generateInvoicePdf = async (invoiceData, refreshShopProfile = true, appearanceOverride) => {
    const hasIssuerSnapshot = Boolean(
      invoiceData.issuerName || invoiceData.issuerSnapshot?.issuerName
    );
    const currentShopProfile = hasIssuerSnapshot
      ? resolveInvoiceIssuerProfile(invoiceData, invoiceData.shopProfile || shopProfile || readStoredShopProfile())
      : refreshShopProfile
        ? await getCurrentShopProfile(true)
        : invoiceData.shopProfile || shopProfile || readStoredShopProfile();
    if (refreshShopProfile && !hasIssuerSnapshot) setShopProfile(currentShopProfile);
    return buildInvoicePdf({ ...invoiceData, shopProfile: currentShopProfile }, appearanceOverride);
  };

  const resolveCustomerDueState = (previousBalanceValue, totalAmountValue, receivedAmountValue) => {
    const toCents = (value) => {
      const amount = Number(value || 0);
      return Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) : 0;
    };
    const previousBalanceCents = Math.max(toCents(previousBalanceValue), 0);
    const totalAmountCents = Math.max(toCents(totalAmountValue), 0);
    const receivedAmountCents = Math.max(toCents(receivedAmountValue), 0);
    const invoiceDueCents = Math.max(totalAmountCents - receivedAmountCents, 0);
    const totalDueCents = previousBalanceCents + invoiceDueCents;
    return {
      invoiceDueAmount: invoiceDueCents / 100,
      totalDueAmount: totalDueCents / 100,
    };
  };

  const syncCustomerProfileDueBalance = async (profileId, balanceToStore) => {
    const amount = Math.max(Number(balanceToStore || 0), 0);
    if (profileId == null || !Number.isFinite(amount)) return false;

    const profileUpdatePayload = {
      dueBalance: amount,
      balanceDue: amount,
      outstandingBalance: amount,
      pendingAmount: amount,
      pendingBalance: amount,
      amountDue: amount,
      totalDue: amount,
      balance: amount,
      receivable: amount,
      outstanding: amount,
    };

    try {
      const response = await apiFetch(API_ENDPOINTS.customerProfileById(profileId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileUpdatePayload),
      });
      if (response.ok) return true;

      logger.warn('Customer profile due sync failed', { status: response.status });
      return false;
    } catch (error) {
      logger.warn('Customer profile due sync exception', { error: error.message || String(error) });
      return false;
    }
  };

  const shareInvoiceViaWhatsApp = async (invoiceData, shareWindow = window, appearanceOverride) => {
    const customerName = invoiceData.customerName || 'there';
    const invoiceShopName = getShopDisplayName(invoiceData.shopProfile || shopProfile);
    const whatsappMessage = `Hi ${customerName}! 😊\n\nThank you for shopping with ${invoiceShopName}. We truly appreciate your support and hope you enjoy your purchase.\n\nYour invoice ${invoiceData.invoiceNo} is ready. Total: ₹${invoiceData.grandTotal.toLocaleString('en-IN')}.\n\nIf you have any questions or need help, we're happy to assist. Have a wonderful day!\n\nWarm regards,\n${invoiceShopName}`;
    const whatsappPhone = invoiceData.customerPhone || '919999999999';
    const filename = `invoice_${invoiceData.invoiceNo}.pdf`;
    openWhatsAppChat(whatsappPhone, whatsappMessage, shareWindow);

    let pdfBlob;
    try {
      const pdf = await generateInvoicePdf(invoiceData, false, appearanceOverride);
      pdfBlob = pdf.output('blob');
    } catch (error) {
      logger.error('Invoice PDF generation failed for WhatsApp sharing', error);
      alert('Unable to prepare the invoice PDF. Please try downloading it instead.');
      return;
    }

    const url = URL.createObjectURL(pdfBlob);

    const downloadLink = document.createElement('a');
    downloadLink.href = url;
    downloadLink.download = filename;
    downloadLink.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const shareInvoiceViaEmail = async (invoiceData, appearanceOverride) => {
    const pdf = await generateInvoicePdf(invoiceData, true, appearanceOverride);
    const pdfBlob = pdf.output('blob');
    const url = URL.createObjectURL(pdfBlob);

    const downloadLink = document.createElement('a');
    downloadLink.href = url;
    downloadLink.download = `invoice_${invoiceData.invoiceNo}.pdf`;
    downloadLink.click();

    const recipient = invoiceData.customerEmail || 'sales@ibenterprises.com';
    const subject = `Invoice ${invoiceData.invoiceNo} - Receipt`;
    const body = `Dear ${invoiceData.customerName},\n\nReceipt for Invoice ${invoiceData.invoiceNo} attached.\n\nGrand Total: ₹${invoiceData.grandTotal.toLocaleString('en-IN')}\nDate: ${new Date().toLocaleDateString('en-IN')}`;
    window.location.href = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const downloadInvoicePdf = async (invoiceData, downloadWindow = window, appearanceOverride) => {
    const pdf = await generateInvoicePdf(invoiceData, true, appearanceOverride);
    const url = URL.createObjectURL(pdf.output('blob'));
    const link = downloadWindow.document.createElement('a');
    const safeInvoiceNo = String(invoiceData.invoiceNo || 'invoice')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    link.href = url;
    link.download = `invoice_${safeInvoiceNo}.pdf`;
    downloadWindow.document.body.appendChild(link);
    link.click();
    link.remove();
    downloadWindow.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openInvoiceWindow = (invoiceData) => {
    const invoiceAppearance = readInvoiceAppearance();
    const templateClassName = getInvoiceTemplateClassName(invoiceAppearance);
    const appearanceCssVariables = getInvoicePreviewCssVariables(invoiceAppearance);
    const previewWindow = window.open('', '_blank');
    if (!previewWindow) {
      alert('Please allow pop-ups to view the generated invoice preview.');
      return;
    }

    const invoiceShopProfile = invoiceData.shopProfile || shopProfile;
    const isNonGst = invoiceData.billType === BILL_TYPES.NON_GST;
    const invoiceIssuerName = escapeHtml(getShopDisplayName(invoiceShopProfile));
    const invoiceIssuerGstin = escapeHtml(invoiceShopProfile.gstin || invoiceShopProfile.gstNumber || '');
    const invoiceIssuerAddress = escapeHtml(invoiceShopProfile.address || '');
    const invoiceIssuerPhone = escapeHtml(invoiceShopProfile.phone || invoiceShopProfile.contactNumber || '');
    const invoiceIssuerEmail = escapeHtml(invoiceShopProfile.email || invoiceShopProfile.supportEmail || '');
    const taxComponentType = invoiceData.taxComponentType === 'IGST' ? 'IGST' : 'CGST_SGST';
    const placeOfSupplyLabel = isNonGst ? '' : INDIAN_GST_STATES.find(
      ({ code }) => code === String(invoiceData.placeOfSupplyState || '')
    )?.name || invoiceData.placeOfSupplyState || '';
    const safeInvoiceNo = escapeHtml(invoiceData.invoiceNo);
    const safeCustomerName = escapeHtml(invoiceData.customerName);
    const safeCustomerPhone = escapeHtml(invoiceData.customerPhone);
    const safeCustomerEmail = escapeHtml(invoiceData.customerEmail || 'N/A');
    const safeCustomerAddress = escapeHtml(String(
      invoiceData.customerAddress
      || invoiceData.receiptAddress
      || invoiceData.customer?.address
      || ''
    ).trim());
    const safeCustomerState = escapeHtml(placeOfSupplyLabel);
    const safePaymentMethod = escapeHtml(invoiceData.paymentMethod || 'Cash');
    const safePaymentStatus = escapeHtml(invoiceData.paymentStatus);
    const invoiceQuantityLabel = invoiceData.pharmacyInventoryEnabled
      ? [...invoiceData.items.reduce((quantities, item) => {
        const unit = item.unit || 'unit';
        quantities.set(unit, (quantities.get(unit) || 0) + Number(item.qty || 0));
        return quantities;
      }, new Map())]
        .map(([unit, quantity]) => formatQuantityWithUnit(quantity, unit))
        .join(', ')
      : invoiceData.items.reduce((sum, item) => sum + Number(item.qty || 0), 0);
    const invoiceRows = invoiceData.items.map((item, index) => {
      const amount = Number(item.price) * Number(item.qty);
      const enteredUnitPrice = Number(item.enteredPrice ?? item.price);
      const taxableAmount = Number(item.taxableAmount ?? amount);
      const gstValue = isNonGst ? 0 : Number(item.taxAmount ?? (taxableAmount * Number(item.gst || 0)) / 100);
      const cgstValue = isNonGst || taxComponentType === 'IGST' ? 0 : Number(item.cgstAmount ?? (gstValue / 2));
      const sgstValue = isNonGst || taxComponentType === 'IGST' ? 0 : Number(item.sgstAmount ?? (gstValue - cgstValue));
      const igstValue = isNonGst ? 0 : Number(item.igstAmount ?? item.igst ?? (taxComponentType === 'IGST' ? gstValue : 0));
      const total = taxableAmount + gstValue;
      const safeItemName = escapeHtml(item.name || '-');
      const batchDetails = pharmacyInventoryEnabled ? getInvoiceBatchDetails(item) : '';
      const safeBatchDetails = escapeHtml(batchDetails);
      const safeHsn = escapeHtml(item.hsn || '9999');
      const safeQuantity = escapeHtml(invoiceData.pharmacyInventoryEnabled
        ? formatQuantityWithUnit(item.qty, item.unit || 'unit')
        : item.qty);
      if (isNonGst) {
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${safeItemName}${safeBatchDetails ? `<br><small>${safeBatchDetails}</small>` : ''}</td>
            <td>${safeQuantity}</td>
            <td>₹${enteredUnitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}${invoiceData.pharmacyInventoryEnabled ? `<br><small>per ${escapeHtml(item.unit || 'unit')}</small>` : ''}</td>
            <td>₹${taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
            <td>₹${total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
        `;
      }

      const taxComponentCells = taxComponentType === 'IGST'
        ? `<td>₹${igstValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>`
        : `<td>₹${cgstValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td><td>₹${sgstValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>`;
      return `
        <tr>
          <td>${index + 1}</td>
          <td>${safeItemName}${safeBatchDetails ? `<br><small>${safeBatchDetails}</small>` : ''}</td>
          <td>${safeHsn}</td>
          <td>${safeQuantity}</td>
          <td>₹${enteredUnitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}${invoiceData.pharmacyInventoryEnabled ? `<br><small>per ${escapeHtml(item.unit || 'unit')}</small>` : ''}</td>
          <td>₹${taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          <td>${isNonGst ? 0 : escapeHtml(item.gst ?? item.gstRate ?? 0)}%</td>
          ${taxComponentCells}
          <td>₹${total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
        </tr>
      `;
    }).join('');

    previewWindow.shareInvoiceViaWhatsApp = async () => shareInvoiceViaWhatsApp(invoiceData, previewWindow, invoiceAppearance);
    previewWindow.shareInvoiceViaEmail = async () => shareInvoiceViaEmail(invoiceData, invoiceAppearance);
    previewWindow.downloadInvoicePdf = async () => {
      try {
        await downloadInvoicePdf(invoiceData, previewWindow, invoiceAppearance);
      } catch (error) {
        logger.error('Invoice PDF download failed', error);
        previewWindow.alert('Unable to download the invoice PDF. Please try again.');
      }
    };

    const receivedAmount = Number(invoiceData.receivedAmount ?? invoiceData.paidAmount ?? invoiceData.amountPaid ?? 0);
    const previousBalance = Number(invoiceData.previousBalance ?? 0);
    const invoiceDueAmount = Math.max(Number(invoiceData.grandTotal || 0) - receivedAmount, 0);
    const balanceAmount = Number(invoiceData.balanceAmount ?? previousBalance + invoiceDueAmount);
    const currentBalance = Number(invoiceData.currentBalance ?? balanceAmount);
    const dueAmount = Math.max(currentBalance, 0);

    previewWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Invoice ${safeInvoiceNo}</title>
          <style>
            ${appearanceCssVariables}

            ${INVOICE_PREVIEW_TEMPLATE_STYLES}

            :root {
              --invoice-dark: #0f172a;
              --invoice-gray: #475569;
              --invoice-border: #e2e8f0;
              --invoice-soft: #f8fafc;
              --invoice-shadow: rgba(15, 23, 42, 0.08);
            }

            @page {
              size: A4;
              margin: 12mm;
            }

            * { box-sizing: border-box; }

            html, body {
              margin: 0;
              padding: 0;
              color: var(--invoice-dark);
              background: #eef2f7;
              font-family: 'Segoe UI', Arial, sans-serif;
            }

            body {
              min-height: 100vh;
              padding: 24px;
            }

            .invoice-shell {
              max-width: 980px;
              margin: 0 auto;
              background: #ffffff;
              padding: 0 0 20px;
              border-radius: 16px;
              box-shadow: 0 20px 40px var(--invoice-shadow);
              border: 1px solid rgba(148, 163, 184, 0.2);
              overflow: hidden;
            }

            .invoice-header-band {
              background: linear-gradient(135deg, var(--invoice-green), #0f766e);
              color: #fff;
              padding: 16px 26px 14px;
            }

            .invoice-header-band h1 {
              margin: 0;
              font-size: 30px;
              font-weight: 800;
              letter-spacing: -0.04em;
            }

            .invoice-header-grid {
              display: grid;
              grid-template-columns: 1.4fr 0.6fr;
              gap: 18px;
              align-items: end;
            }

            .brand-meta {
              font-size: 12px;
              line-height: 1.7;
              opacity: 0.95;
            }

            .invoice-summary {
              background: rgba(255,255,255,0.1);
              border: 1px solid rgba(255,255,255,0.18);
              border-radius: 12px;
              padding: 12px 14px;
              font-size: 12px;
              line-height: 1.8;
            }

            .invoice-body {
              padding: 24px 26px 10px;
            }

            .customer-grid {
              display: grid;
              grid-template-columns: repeat(2, minmax(180px, 1fr));
              gap: 14px 20px;
              padding: 10px 0 18px;
              border-bottom: 2px solid var(--invoice-border);
              font-size: 14px;
              color: var(--invoice-gray);
            }

            .customer-grid strong {
              display: inline-block;
              min-width: 86px;
              color: var(--invoice-dark);
            }

            .customer-address {
              grid-column: 1 / -1;
              overflow-wrap: anywhere;
              white-space: pre-wrap;
            }

            .status-pill {
              display: inline-block;
              padding: 4px 10px;
              border-radius: 999px;
              font-size: 11px;
              font-weight: 700;
              text-transform: uppercase;
            }
            .status-paid { background: #dcfce7; color: #166534; }
            .status-pending { background: #fef3c7; color: #92400e; }

            table {
              width: 100%;
              border-collapse: collapse;
              margin-top: 18px;
            }

            .invoice-table-wrap {
              width: 100%;
              overflow-x: auto;
              -webkit-overflow-scrolling: touch;
            }

            th, td {
              padding: 10px 8px;
              border-bottom: 1px solid var(--invoice-border);
              text-align: left;
              font-size: 12px;
              vertical-align: middle;
            }

            th {
              background: var(--invoice-green);
              color: white;
              font-weight: 700;
            }

            tbody tr:nth-child(even) {
              background: #f8fafc;
            }

            .totals {
              margin-top: 18px;
              margin-left: auto;
              width: min(360px, 100%);
              background: #f8fafc;
              border: 1px solid var(--invoice-border);
              border-radius: 12px;
              padding: 12px 14px;
            }

            .totals-row {
              display: flex;
              justify-content: space-between;
              gap: 12px;
              padding: 8px 0;
              font-size: 13px;
              color: var(--invoice-gray);
              border-bottom: 1px solid var(--invoice-border);
            }

            .totals-row:last-child {
              border-bottom: none;
            }

            .grand {
              padding-top: 10px;
              font-size: 22px;
              font-weight: 800;
              letter-spacing: -0.04em;
              color: var(--invoice-dark);
            }

            .invoice-bottom {
              display: grid;
              grid-template-columns: 1.15fr 0.85fr;
              gap: 20px;
              margin-top: 22px;
              align-items: start;
            }

            .words-panel,
            .summary-panel {
              border: 1px solid var(--invoice-border);
              border-radius: 12px;
              background: #f8fafc;
              padding: 12px 14px;
            }

            .words-panel h4,
            .summary-panel h4 {
              margin: 0 0 10px;
              font-size: 13px;
              color: var(--invoice-dark);
            }

            .words-panel p {
              margin: 0;
              font-size: 12px;
              color: var(--invoice-gray);
              line-height: 1.7;
            }

            .summary-row {
              display: flex;
              justify-content: space-between;
              gap: 12px;
              padding: 6px 0;
              font-size: 12px;
              color: var(--invoice-gray);
              border-bottom: 1px solid var(--invoice-border);
            }

            .summary-row:last-child {
              border-bottom: none;
            }

            .summary-row.total {
              margin-top: 4px;
              padding-top: 10px;
              font-size: 13px;
              font-weight: 800;
              color: var(--invoice-dark);
            }

            .notes-wrap {
              margin: 20px 0 8px;
              font-size: 12px;
              line-height: 1.7;
              color: var(--invoice-gray);
            }

            .notes-wrap strong {
              color: var(--invoice-dark);
            }

            .toolbar {
              display: flex;
              justify-content: flex-end;
              gap: 12px;
              flex-wrap: wrap;
              margin-top: 18px;
              padding: 0 26px 26px;
            }

            .share-btn {
              border: none;
              border-radius: 10px;
              color: white;
              font-weight: 700;
              font-size: 14px;
              padding: 11px 16px;
              cursor: pointer;
              min-width: 170px;
              box-shadow: 0 8px 18px rgba(15, 23, 42, 0.08);
            }
            .whatsapp { background: linear-gradient(135deg, #22c55e, #16a34a); }
            .email { background: linear-gradient(135deg, #3b82f6, #2563eb); }
            .download { background: linear-gradient(135deg, #64748b, #475569); }
            .close { background: linear-gradient(135deg, #ef4444, #dc2626); }

            @media (max-width: 900px) and (min-width: 701px) {
              body {
                padding: 16px;
              }

              .invoice-header-band {
                padding: 18px 20px 14px;
              }

              .invoice-header-grid {
                grid-template-columns: minmax(0, 1fr) minmax(220px, 0.75fr);
                gap: 14px;
              }

              .brand-meta {
                overflow-wrap: anywhere;
              }

              .invoice-body {
                padding: 20px 20px 10px;
              }

              .invoice-table-wrap table {
                min-width: 760px;
              }

              .toolbar {
                padding: 0 20px 20px;
                gap: 8px;
              }

              .share-btn {
                min-width: 140px;
              }
            }

            @media (max-width: 700px) {
              .invoice-shell {
                width: 100%;
                margin: 0;
                border-radius: 0;
                box-shadow: none;
              }

              body {
                padding: 8px;
              }

              .invoice-header-band {
                padding: 18px 16px 14px;
              }

              .invoice-header-grid {
                grid-template-columns: 1fr;
                gap: 10px;
              }

              .invoice-header-grid h1 {
                font-size: 1.8rem;
              }

              .brand-meta,
              .invoice-summary {
                font-size: 11px;
              }

              .invoice-body {
                padding: 16px 14px 8px;
              }

              .customer-grid {
                grid-template-columns: 1fr;
                gap: 8px;
                font-size: 12px;
              }

              table {
                min-width: 680px;
              }

              .invoice-table-wrap {
                margin-right: -14px;
                padding-right: 14px;
              }

              th, td {
                padding: 8px 6px;
                font-size: 10.5px;
              }

              .totals {
                width: 100%;
                margin-top: 14px;
              }

              .totals-row {
                font-size: 12px;
              }

              .grand {
                font-size: 18px;
              }

              .invoice-bottom {
                grid-template-columns: 1fr;
              }

              .notes-wrap {
                font-size: 11px;
              }

              .toolbar {
                justify-content: stretch;
                padding: 0 14px 18px;
                gap: 10px;
              }

              .share-btn {
                flex: 1 1 100%;
                min-width: 0;
                width: 100%;
              }
            }

            @media print {
              html, body {
                background: #fff;
                padding: 0;
              }

              body {
                zoom: 1;
              }

              .invoice-shell {
                max-width: none;
                width: 100%;
                border: none;
                box-shadow: none;
                border-radius: 0;
              }

              .toolbar {
                display: none !important;
              }

              .invoice-table-wrap {
                overflow: visible;
              }

              .invoice-table-wrap table {
                min-width: 0;
              }

              .notes-wrap {
                page-break-inside: avoid;
              }
            }
          </style>
        </head>
        <body>
          <div class="invoice-shell ${templateClassName}">
            <div class="invoice-header-band">
              <div class="invoice-header-grid">
                <div>
                  <h1>${invoiceIssuerName}</h1>
                  <div class="brand-meta">${isNonGst ? '' : `GSTIN: ${invoiceIssuerGstin}<br>`}${invoiceIssuerAddress}<br> ${invoiceIssuerPhone}<br> ${invoiceIssuerEmail}</div>
                </div>
                <div class="invoice-summary">
                  <div><strong>Invoice:</strong> ${safeInvoiceNo}</div>
                  <div><strong>Date:</strong> ${new Date().toLocaleDateString('en-IN')}</div>
                  <div><strong>Type:</strong> ${invoiceData.billType === BILL_TYPES.NON_GST ? 'Non-GST Bill' : 'GST Bill'}</div>
                  <div><strong>Status:</strong> <span class="status-pill ${invoiceData.paymentStatus === 'paid' ? 'status-paid' : 'status-pending'}">${safePaymentStatus}</span></div>
                </div>
              </div>
            </div>

            <div class="invoice-body">
              <div class="customer-grid">
                <div><strong>Customer:</strong> ${safeCustomerName}</div>
                <div><strong>Phone:</strong> ${safeCustomerPhone}</div>
                ${safeCustomerAddress ? `<div class="customer-address"><strong>Address:</strong> ${safeCustomerAddress}</div>` : ''}
                <div><strong>Email:</strong> ${safeCustomerEmail}</div>
                ${safeCustomerState ? `<div><strong>Place of supply:</strong> ${safeCustomerState}</div>` : ''}
                <div><strong>Payment:</strong> ${safePaymentMethod}</div>
              </div>

              <div class="invoice-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>S.No</th>
                      <th>Item</th>
                      ${isNonGst ? '' : '<th>HSN</th>'}
                      <th>Qty</th>
                      <th>${!isNonGst && invoiceData.taxPricingMode === TAX_PRICE_MODES.INCLUSIVE ? 'Rate incl.' : 'Rate'}</th>
                      <th>${isNonGst ? 'Amount' : 'Taxable'}</th>
                      ${isNonGst ? '' : `<th>GST%</th>${taxComponentType === 'IGST' ? '<th>IGST</th>' : '<th>CGST</th><th>SGST</th>'}`}
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${invoiceRows}
                  </tbody>
                </table>
              </div>

              <div class="totals">
                <div class="totals-row"><span>Total Qty</span><span>${escapeHtml(invoiceQuantityLabel)}</span></div>
                <div class="totals-row"><span>${!isNonGst && invoiceData.taxPricingMode === TAX_PRICE_MODES.INCLUSIVE ? 'Taxable Subtotal' : 'Subtotal'}</span><span>₹${invoiceData.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                ${invoiceData.promoCode ? `<div class="totals-row"><span>Promo code</span><span>${escapeHtml(invoiceData.promoCode)}</span></div>` : ''}
                ${Number(invoiceData.promoDiscountAmount) > 0 ? `<div class="totals-row"><span>Promo savings (included above)</span><span>₹${Number(invoiceData.promoDiscountAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>` : ''}
                ${invoiceData.billType === BILL_TYPES.NON_GST ? '' : `<div class="totals-row"><span>${invoiceData.taxPricingMode === TAX_PRICE_MODES.INCLUSIVE ? `${taxComponentType === 'IGST' ? 'IGST' : 'GST'} included` : `${taxComponentType === 'IGST' ? 'IGST' : 'GST'} Total`}</span><span>₹${invoiceData.gst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>`}
                <div class="totals-row grand"><span>Grand Total</span><span>₹${invoiceData.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
              </div>

              <div class="invoice-bottom">
                <div class="words-panel">
                  <h4>Invoice Amount in Words</h4>
                  <p>${(invoiceData.grandTotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} only</p>
                </div>

                <div class="summary-panel">
                  <h4>Summary</h4>
                  <div class="summary-row"><span>Sub Total</span><span>₹${(invoiceData.subtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row"><span>Total</span><span>₹${(invoiceData.grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row"><span>Received Amount</span><span>₹${receivedAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row"><span>Previous Balance</span><span>₹${previousBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row"><span>Due Amount</span><span>₹${dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row total"><span>Balance</span><span>₹${currentBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>
                  <div class="summary-row"><span>Payment mode</span><span>${safePaymentMethod}</span></div>
                </div>
              </div>

              <div class="notes-wrap">
                <div><strong>Terms and Conditions</strong></div>
                <div>NO Guarantee</div>
                <div>NO Warranty</div>
                <div>NO Exchange</div>
              </div>
            </div>

            <div class="toolbar">
              <button class="share-btn whatsapp" onclick="window.shareInvoiceViaWhatsApp();">📱 WhatsApp PDF</button>
              <button class="share-btn email" onclick="window.shareInvoiceViaEmail();">✉️ Email PDF</button>
              <button class="share-btn download" onclick="window.downloadInvoicePdf();">⬇️ Download PDF</button>
              <button class="share-btn close" type="button" aria-label="Close invoice" onclick="window.close();">✕ Close</button>
            </div>
          </div>
        </body>
      </html>
    `);

    previewWindow.document.close();
    previewWindow.focus();
  };

  // Generate invoice
  const submitInvoice = async (status, amountReceived = 0) => {
    if (!isBillingWritable || invoiceSubmissionInProgressRef.current) return;
    if (invoiceRecoveryInvoiceNo) {
      alert(`Invoice ${invoiceRecoveryInvoiceNo} may already have been saved. Check the invoice history before allowing another submission.`);
      return;
    }
    const receiptAddress = buildReceiptAddress(customer);
    if (receiptAddress.length > 500) {
      alert('The complete receipt address must be 500 characters or fewer.');
      return;
    }

    invoiceSubmissionInProgressRef.current = true;
    setIsSubmittingInvoice(true);
    let invoiceRequestStarted = false;
    let invoiceResponseReceived = false;
    let invoiceOutcomeUncertain = false;
    let submittedInvoiceNumber = '';
    try {
      if (billType === BILL_TYPES.GST && gstInvoiceValidationErrors.length > 0) {
        throw new Error(gstInvoiceValidationErrors.join(' '));
      }

      if (issuerType === 'ORGANIZATION') {
        if (!issuerProfileReady || !canIssueOrganizationInvoice) {
          throw new Error('The store organization assignment could not be verified. Select the store as invoice issuer and try again.');
        }
        if (billType === BILL_TYPES.GST && !canIssueOrganizationGstInvoice) {
          throw new Error('Organization-issued GST invoices require the assigned organization’s GSTIN and address.');
        }
      }

      const selectedIssuerProfile = getInvoiceIssuerProfile(issuerType, shopProfile);
      const normalizedStatus = status === 'paid' ? 'paid' : status === 'partial' ? 'partial' : 'pending';
      const paidAmount = Number(amountReceived) || 0;
      const requestedReceivedAmount = normalizedStatus === 'paid' ? grandTotal : Math.max(Math.min(paidAmount, grandTotal), 0);
      const customerBalanceSnapshot = await resolveCustomerPreviousBalance();
      const previousBalance = customerBalanceSnapshot.balance;
      const shouldRecordPayment = requestedReceivedAmount > 0;
      const initialPaymentStatus = shouldRecordPayment ? 'pending' : normalizedStatus;
      const initialPaidAmount = shouldRecordPayment ? 0 : requestedReceivedAmount;
      const initialBalance = resolveCustomerDueState(previousBalance, grandTotal, initialPaidAmount).totalDueAmount;

      const payload = {
        customerName: customer.name || 'Walk-in Customer',
        customerPhone: customer.phone || '0000000000',
        customerGstin: isGstBill ? customer.gstin.trim().toUpperCase() : undefined,
        customerAddress: receiptAddress,
        receiptAddress,
        customerState: placeOfSupplyState || '',
        paymentMethod,
        paymentStatus: initialPaymentStatus,
        status: initialPaymentStatus,
        paidAmount: initialPaidAmount,
        amountPaid: initialPaidAmount,
        receivedAmount: initialPaidAmount,
        previousBalance,
        balanceAmount: initialBalance,
        currentBalance: initialBalance,
        subtotal,
        gstAmount,
        grandTotal,
        totalAmount: grandTotal,
        billType,
        taxPricingMode: isGstBill ? taxPriceMode : TAX_PRICE_MODES.EXCLUSIVE,
        placeOfSupplyState: isGstBill ? placeOfSupplyState : undefined,
        issuerType,
        isGstInvoice: billType === BILL_TYPES.GST,
        promoCode: cart.find((item) => item.appliedOffer?.promoCode)?.appliedOffer.promoCode || '',
        items: cart.map((item) => {
          const taxSummary = getItemTaxSummary(item, item.qty);
          const inclusivePrice = isGstBill && taxPriceMode === TAX_PRICE_MODES.INCLUSIVE;
          return {
            productId: item.id,
            name: item.name,
            sku: item.sku || '',
            hsn: item.hsn,
            gstRate: Number(taxSummary.gstRate),
            cgst: taxSummary.cgstAmount,
            sgst: taxSummary.sgstAmount,
            igst: taxSummary.igstAmount,
            price: inclusivePrice
              ? Number((taxSummary.taxableAmount / Math.max(Number(item.qty) || 1, 1)).toFixed(4))
              : Number(item.price) || 0,
            enteredPrice: Number(item.price) || 0,
            qty: Number(item.qty) || 0,
            category: item.category || 'default',
            taxPricingMode: inclusivePrice ? TAX_PRICE_MODES.INCLUSIVE : TAX_PRICE_MODES.EXCLUSIVE,
            taxableAmount: taxSummary.taxableAmount,
            taxAmount: Number(taxSummary.taxAmount) || 0,
            cgstAmount: taxSummary.cgstAmount,
            sgstAmount: taxSummary.sgstAmount,
            igstAmount: taxSummary.igstAmount,
          };
        })
      };

      logger.info('Submitting invoice to backend', { billType, issuerType, itemCount: cart.length });
      const invoiceEndpoint = billType === BILL_TYPES.NON_GST ? API_ENDPOINTS.nonGstInvoices : API_ENDPOINTS.invoices;
      const requestFingerprint = JSON.stringify(payload);
      if (invoiceIdempotencyRef.current?.fingerprint !== requestFingerprint) {
        invoiceIdempotencyRef.current = {
          fingerprint: requestFingerprint,
          key: createSecureIdempotencyKey(),
        };
      }
      invoiceRequestStarted = true;
      const response = await apiFetch(invoiceEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': invoiceIdempotencyRef.current.key,
        },
        body: JSON.stringify(payload),
      });
      invoiceResponseReceived = true;
      invoiceOutcomeUncertain = response.ok || response.status >= 500;

      let result;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('json')) {
        result = await response.json();
      } else {
        result = await response.text();
      }

      if (!response.ok) {
        throw new Error(getApiErrorMessage(
          response.status,
          typeof result === 'string' ? result : (result?.message || result?.data?.message || result?.error),
          'Invoice save failed.',
        ));
      }
      invoiceIdempotencyRef.current = null;

      const savedInvoice = result?.invoice
        ?? result?.data?.invoice
        ?? (result?.data && typeof result.data === 'object' ? result.data : result);
      const generatedInvoiceNo = savedInvoice?.invoiceNo || result?.invoiceNo || invoiceNo;
      submittedInvoiceNumber = generatedInvoiceNo;
      const serverSubtotal = Number(savedInvoice?.subtotal ?? savedInvoice?.subTotal);
      const serverGstAmount = Number(savedInvoice?.gstAmount ?? savedInvoice?.totalGst ?? savedInvoice?.gst);
      const serverGrandTotal = Number(savedInvoice?.grandTotal ?? savedInvoice?.totalAmount);
      const serverItems = Array.isArray(savedInvoice?.items)
        ? savedInvoice.items
        : Array.isArray(result?.items) ? result.items : [];
      const serverPharmacyBatchAllocations = Array.isArray(savedInvoice?.pharmacyBatchAllocations)
        ? savedInvoice.pharmacyBatchAllocations
        : Array.isArray(result?.pharmacyBatchAllocations)
          ? result.pharmacyBatchAllocations
          : Array.isArray(result?.data?.pharmacyBatchAllocations)
            ? result.data.pharmacyBatchAllocations
            : [];
      const getItemPharmacyAllocations = (serverItem, cartItem) => {
        const directAllocations = serverItem?.pharmacyBatchAllocations;
        if (Array.isArray(directAllocations) && directAllocations.length > 0) return directAllocations;
        return serverPharmacyBatchAllocations.filter((allocation) => {
          const allocationProductId = allocation.productId ?? allocation.product?.id;
          if (allocationProductId !== undefined && allocationProductId !== null) {
            return String(allocationProductId) === String(cartItem.id);
          }
          const allocationProductName = allocation.productName ?? allocation.product?.name;
          if (allocationProductName) {
            return String(allocationProductName).toLowerCase() === String(cartItem.name).toLowerCase();
          }
          return cart.length === 1;
        });
      };
      const hasServerTaxData = Number.isFinite(serverSubtotal)
        && Number.isFinite(serverGstAmount)
        && Number.isFinite(serverGrandTotal)
        && serverItems.length === cart.length
        && serverItems.every((item) => (
          isValidHsnCode(item.hsn ?? item.hsnCode ?? item.hsnSac)
          && Number.isFinite(Number(item.enteredPrice))
          && Number.isFinite(Number(item.taxableAmount))
          && Number.isFinite(Number(item.taxAmount))
          && Number.isFinite(Number(item.gstRate ?? item.gst))
          && Number.isFinite(Number(item.cgstAmount ?? item.cgst))
          && Number.isFinite(Number(item.sgstAmount ?? item.sgst))
          && Number.isFinite(Number(item.igstAmount ?? item.igst))
        ));
      if (billType === BILL_TYPES.GST && !hasServerTaxData) {
        throw new Error(`Invoice ${generatedInvoiceNo} was saved, but the server response did not include its calculated tax totals and item breakdown. No payment was recorded; contact support before retrying.`);
      }
      const authoritativeSubtotal = hasServerTaxData ? serverSubtotal : subtotal;
      const authoritativeGstAmount = hasServerTaxData ? serverGstAmount : gstAmount;
      const authoritativeGrandTotal = hasServerTaxData ? serverGrandTotal : grandTotal;
      const authoritativeReceivedAmount = normalizedStatus === 'paid'
        ? authoritativeGrandTotal
        : Math.max(Math.min(paidAmount, authoritativeGrandTotal), 0);
      const authoritativeTaxPricingMode = String(
        savedInvoice?.taxPricingMode || (isGstBill ? taxPriceMode : TAX_PRICE_MODES.EXCLUSIVE)
      ).toLowerCase() === TAX_PRICE_MODES.INCLUSIVE
        ? TAX_PRICE_MODES.INCLUSIVE
        : TAX_PRICE_MODES.EXCLUSIVE;
      const authoritativePlaceOfSupplyState = normalizeIndianGstState(
        savedInvoice?.placeOfSupplyState ?? placeOfSupplyState
      );
      const authoritativeTaxComponentType = savedInvoice?.taxComponentType === 'IGST'
        || serverItems.some((item) => Number(item.igstAmount ?? item.igst ?? 0) > 0)
        || isInterStateSupply
        ? 'IGST'
        : 'CGST_SGST';
      const authoritativeItems = hasServerTaxData
        ? serverItems.map((item, index) => {
          const enteredPrice = Number(item.enteredPrice ?? item.price ?? cart[index].price);
          return {
            name: item.name ?? item.productName ?? cart[index].name,
            unit: item.unit ?? cart[index].inventoryUnit ?? 'unit',
            pharmacyBatchAllocations: getItemPharmacyAllocations(item, cart[index]),
            hsn: item.hsn ?? item.hsnCode ?? item.hsnSac ?? cart[index].hsn,
            qty: Number(item.qty ?? item.quantity ?? cart[index].qty),
            price: Number(item.price ?? item.enteredPrice ?? cart[index].price),
            enteredPrice,
            gst: Number(item.gstRate ?? item.gst),
            taxableAmount: Number(item.taxableAmount),
            taxAmount: Number(item.taxAmount),
            cgstAmount: Number(item.cgstAmount ?? item.cgst ?? 0),
            sgstAmount: Number(item.sgstAmount ?? item.sgst ?? 0),
            igstAmount: Number(item.igstAmount ?? item.igst ?? 0),
          };
        })
        : cart.map((item, index) => {
          const taxSummary = getItemTaxSummary(item, item.qty);
          const serverItem = serverItems[index] || {};
          return {
            name: item.name,
            unit: serverItem.unit ?? serverItem.inventoryUnit ?? item.inventoryUnit ?? getInventoryUnit(item),
            pharmacyBatchAllocations: getItemPharmacyAllocations(serverItem, item),
            hsn: item.hsn,
            qty: Number(item.qty) || 0,
            price: Number(item.price) || 0,
            enteredPrice: Number(item.price) || 0,
            gst: Number(taxSummary.gstRate) || 0,
            taxableAmount: taxSummary.taxableAmount,
            taxAmount: taxSummary.taxAmount,
            cgstAmount: taxSummary.cgstAmount,
            sgstAmount: taxSummary.sgstAmount,
            igstAmount: taxSummary.igstAmount,
          };
        });
      const receivedAmount = authoritativeReceivedAmount;
      logger.info('Invoice generated and saved', { invoiceNo: generatedInvoiceNo, billType });

      let paymentRecorded = !shouldRecordPayment;
      let paymentWarning = '';
      if (shouldRecordPayment) {
        const invoiceId = savedInvoice?.id ?? savedInvoice?.invoiceId ?? result?.id ?? result?.invoiceId;
        if (invoiceId == null) {
          paymentWarning = 'The server did not return an invoice ID for recording the payment.';
        } else {
          const paymentEndpoint = billType === BILL_TYPES.NON_GST
            ? API_ENDPOINTS.nonGstInvoicePaymentsById(invoiceId)
            : API_ENDPOINTS.invoicePaymentsById(invoiceId);
          try {
            const paymentResponse = await apiFetch(paymentEndpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                amount: receivedAmount,
                method: normalizePaymentMethod(paymentMethod),
                referenceNo: null,
                idempotencyKey: createSecureIdempotencyKey(),
              }),
            });
            const paymentResult = await paymentResponse.json().catch(() => ({}));
            if (!paymentResponse.ok) {
              throw new Error(paymentResult.message || paymentResult.error
                || `Payment could not be recorded (${paymentResponse.status}).`);
            }
            paymentRecorded = true;
          } catch (paymentError) {
            paymentWarning = paymentError.message || 'Payment recording could not be confirmed.';
            logger.error('Invoice saved but payment recording failed', {
              invoiceId,
              invoiceNo: generatedInvoiceNo,
              error: paymentWarning,
            });
          }
        }
      }

      const recordedAmount = paymentRecorded ? receivedAmount : 0;
      const recordedStatus = paymentRecorded
        ? receivedAmount >= authoritativeGrandTotal ? 'paid' : normalizedStatus
        : 'pending';
      const recordedBalance = resolveCustomerDueState(previousBalance, authoritativeGrandTotal, recordedAmount).totalDueAmount;
      setPaymentStatus(recordedStatus);

      let customerBalanceWarning = '';
      try {
        const customerProfileId = savedInvoice?.customerProfileId
          ?? savedInvoice?.customerProfile?.id
          ?? result?.customerProfileId
          ?? result?.customerProfile?.id
          ?? customerBalanceSnapshot.profileId;
        if (customerProfileId != null
          && !(await syncCustomerProfileDueBalance(customerProfileId, recordedBalance))) {
          customerBalanceWarning = 'The invoice was saved, but the customer profile balance could not be synchronized.';
        }
      } catch (error) {
        logger.warn('Customer profile sync skipped after invoice save', error);
        customerBalanceWarning = 'The invoice was saved, but the customer profile balance could not be synchronized.';
      }

      const returnedIssuerSnapshot = savedInvoice?.issuerSnapshot
        ?? result?.issuerSnapshot
        ?? savedInvoice
        ?? {};
      const issuerSnapshot = {
        issuerType: returnedIssuerSnapshot.issuerType || issuerType,
        issuerName: returnedIssuerSnapshot.issuerName
          || savedInvoice?.issuerName
          || result?.issuerName
          || selectedIssuerProfile.businessName,
        issuerGstin: returnedIssuerSnapshot.issuerGstin
          ?? savedInvoice?.issuerGstin
          ?? selectedIssuerProfile.gstin
          ?? '',
        issuerAddress: returnedIssuerSnapshot.issuerAddress
          ?? savedInvoice?.issuerAddress
          ?? selectedIssuerProfile.address
          ?? '',
        issuerPhone: returnedIssuerSnapshot.issuerPhone
          ?? savedInvoice?.issuerPhone
          ?? selectedIssuerProfile.phone
          ?? '',
        issuerEmail: returnedIssuerSnapshot.issuerEmail
          ?? savedInvoice?.issuerEmail
          ?? selectedIssuerProfile.email
          ?? '',
      };
      const invoiceIssuerProfile = resolveInvoiceIssuerProfile(
        { issuerSnapshot },
        selectedIssuerProfile
      );

      const previewInvoice = {
        invoiceNo: generatedInvoiceNo,
        customerName: savedInvoice?.customerName || customer.name || 'Walk-in Customer',
        customerPhone: customer.phone || '0000000000',
        customerEmail: customer.email || '',
        customerAddress: receiptAddress,
        receiptAddress,
        customerState: authoritativePlaceOfSupplyState,
        placeOfSupplyState: authoritativePlaceOfSupplyState,
        paymentMethod,
        paymentStatus: recordedStatus,
        paidAmount: recordedAmount,
        amountPaid: recordedAmount,
        receivedAmount: recordedAmount,
        previousBalance,
        balanceAmount: recordedBalance,
        currentBalance: recordedBalance,
        billType,
        taxPricingMode: authoritativeTaxPricingMode,
        taxComponentType: authoritativeTaxComponentType,
        issuerType: issuerSnapshot.issuerType,
        issuerName: issuerSnapshot.issuerName,
        issuerGstin: issuerSnapshot.issuerGstin,
        issuerAddress: issuerSnapshot.issuerAddress,
        issuerPhone: issuerSnapshot.issuerPhone,
        issuerEmail: issuerSnapshot.issuerEmail,
        issuerSnapshot,
        shopProfile: invoiceIssuerProfile,
        subtotal: authoritativeSubtotal,
        gst: authoritativeGstAmount,
        grandTotal: authoritativeGrandTotal,
        promoCode: savedInvoice?.promoCode
          || cart.find((item) => item.appliedOffer?.promoCode)?.appliedOffer.promoCode
          || '',
        promoDiscountAmount: Number(savedInvoice?.promoDiscountAmount ?? cart.reduce(
          (amount, item) => amount + (item.appliedOffer
            ? Number(item.appliedOffer.discountAmount || 0) * Number(item.qty || 0)
            : 0),
          0,
        )),
        pharmacyInventoryEnabled,
        items: authoritativeItems,
      };

      if (paymentWarning || customerBalanceWarning) {
        alert([
          paymentWarning && `Invoice ${generatedInvoiceNo} was saved, but its payment could not be confirmed. Check the Payment report or Sales page before recording it again. ${paymentWarning}`,
          customerBalanceWarning,
        ].filter(Boolean).join('\n'));
      }
      openInvoiceWindow(previewInvoice);

      await refreshProducts();
      setCartWithRef([]);
      setPromoCodeInput('');
      setPromoCodeError('');
      setCustomer({
        name: '',
        phone: '',
        email: '',
        gstin: '',
        address: '',
        state: '',
        district: '',
        taluka: '',
        pincode: '',
      });
      setInvoiceNo(generatedInvoiceNo);
    } catch (error) {
      if (invoiceRequestStarted && (!invoiceResponseReceived || invoiceOutcomeUncertain)) {
        markInvoiceRecoveryRequired(submittedInvoiceNumber || 'unknown');
      }
      logger.error('Invoice generation failed', error);
      alert(`❌ ${error.message || 'Failed to generate invoice. Please try again.'}`);
    } finally {
      invoiceSubmissionInProgressRef.current = false;
      setIsSubmittingInvoice(false);
    }
  };

  const clearPaymentScreenshot = () => {
    setPaymentScreenshot(null);
    setPaymentScreenshotError('');
    if (paymentScreenshotInputRef.current) paymentScreenshotInputRef.current.value = '';
  };

  useEffect(() => {
    const refreshInventoryProducts = () => { refreshProducts(); };
    window.addEventListener('pharmacy:inventory-changed', refreshInventoryProducts);
    return () => window.removeEventListener('pharmacy:inventory-changed', refreshInventoryProducts);
  }, [refreshProducts]);

  const generateInvoice = async () => {
    if (!isBillingWritable) {
      alert('Your role has read-only billing access.');
      return;
    }

    if (resolvingIssuerProfile) return;

    if (invoiceRecoveryInvoiceNo) {
      alert(`Invoice ${invoiceRecoveryInvoiceNo} may already have been saved. Check the invoice history before allowing another submission.`);
      return;
    }

    if (cart.length === 0) {
      alert('Add items to cart first!');
      return;
    }

    const enteredPromoCode = promoCodeInput.trim().toUpperCase();
    const appliedPromoCode = String(
      cartStateRef.current.find((item) => item.appliedOffer?.promoCode)?.appliedOffer?.promoCode || '',
    ).toUpperCase();
    if (enteredPromoCode && enteredPromoCode !== appliedPromoCode) {
      setPromoCodeError('Apply this code, or clear the field to create the bill without a discount.');
      promoCodeInputRef.current?.focus();
      return;
    }

    if (billType === BILL_TYPES.GST) {
      const invoiceErrors = gstInvoiceValidationErrors.filter(
        (message) => message !== ISSUER_STATE_CONFIGURATION_ERROR
      );
      if (invoiceErrors.length > 0) {
        alert(invoiceErrors.join('\n'));
        return;
      }

      if (!issuerStateCode) {
        setResolvingIssuerProfile(true);
        try {
          const issuer = await resolveIssuerProfileBeforeGstInvoice();
          if (!issuer.stateCode) {
            alert(ISSUER_STATE_CONFIGURATION_ERROR);
            return;
          }
        } finally {
          setResolvingIssuerProfile(false);
        }
      }
    }

    clearPaymentScreenshot();
    setPaymentDialogError('');
    setPaymentDialog({ open: true, step: 'payment-check' });
  };

  const handlePaymentDialogChoice = (paymentCollected) => {
    setPaymentDialogError('');
    if (paymentCollected) {
      clearPaymentScreenshot();
      setPartialPaymentAmount('');
      setPaymentDialog({ open: false, step: 'payment-check' });
      submitInvoice('paid');
      return;
    }

    setPartialPaymentAmount('');
    setPaymentDialog({ open: true, step: 'pending-confirmation' });
  };

  const handlePendingInvoiceDecision = (decision) => {
    if (decision === 'cancel') {
      clearPaymentScreenshot();
      setPartialPaymentAmount('');
      setPaymentDialogError('');
      setPaymentDialog({ open: false, step: 'payment-check' });
      return;
    }

    if (decision === 'partial') {
      const amount = Number(partialPaymentAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setPaymentDialogError('Enter an amount received greater than ₹0, or save this invoice as unpaid.');
        return;
      }
      if (amount > grandTotal) {
        setPaymentDialogError(`The amount received cannot exceed the bill total of ₹${grandTotal.toLocaleString()}.`);
        return;
      }
      clearPaymentScreenshot();
      setPartialPaymentAmount('');
      setPaymentDialogError('');
      setPaymentDialog({ open: false, step: 'payment-check' });
      submitInvoice('partial', amount);
      return;
    }

    clearPaymentScreenshot();
    setPartialPaymentAmount('');
    setPaymentDialogError('');
    setPaymentDialog({ open: false, step: 'payment-check' });
    submitInvoice('pending');
  };
  
  if (loading) {
    return (
      <div className="billing-page">
        <div className="loading">🔄 Loading products from inventory...</div>
      </div>
    );
  }
  
  return (
    <div className="billing-page">
      <header className="page-header">
        <button className="back-btn" onClick={() => navigate('/dashboard')}>
          ← Back to Dashboard
        </button>
        <div className="billing-header-copy">
          <h1>{pharmacyInventoryEnabled ? 'Medical Store Billing' : 'POS Billing'}</h1>
          <p>
            Invoice #{invoiceNo} | Cart: {cart.length} products · {cartQuantity} units
          </p>
          {pharmacyInventoryEnabled && <p className="medical-billing-note">Eligible batch availability is checked when the invoice is saved.</p>}
          {!isBillingWritable && <p className="error-text">Read-only mode: billing viewer access.</p>}
        </div>
      </header>

      {paymentDialog.open && (
        <div
          className="payment-dialog-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setPaymentDialogError('');
              setPaymentDialog({ open: false, step: 'payment-check' });
            }
          }}
        >
          <div className="payment-dialog-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            {paymentDialog.step === 'payment-check' ? (
              <>
                <div className="payment-dialog-icon">💳</div>
                <h3>Finish this bill</h3>
                <p>Choose whether payment has been received for this sale.</p>
                <div className="payment-dialog-actions">
                  <button type="button" className="dialog-btn dialog-btn-secondary" onClick={() => handlePaymentDialogChoice(false)}>
                    Not paid yet
                  </button>
                  <button type="button" className="dialog-btn dialog-btn-primary" onClick={() => handlePaymentDialogChoice(true)}>
                    Paid in full
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="payment-dialog-icon warning">⚠️</div>
                <h3>Payment not received yet</h3>
                <p>Save the bill as unpaid, or enter an amount received to record a partial payment.</p>

                <div className="partial-payment-customer-meta">
                  <div className="partial-payment-customer-name">
                    Customer: <strong>{customer?.name || 'Walk-in Customer'}</strong>
                  </div>
                  <div className="partial-payment-due-pill">
                    Due balance: ₹{readCustomerDueBalance(customer).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="partial-payment-field-wrap">
                  <label htmlFor="partial-payment-amount" className="partial-payment-label">Amount received for a partial payment</label>
                  <input
                    id="partial-payment-amount"
                    type="number"
                    min="0.01"
                    max={grandTotal}
                    step="0.01"
                    inputMode="decimal"
                    className="partial-payment-input"
                    value={partialPaymentAmount}
                    onChange={(event) => {
                      setPartialPaymentAmount(event.target.value);
                      setPaymentDialogError('');
                    }}
                    aria-describedby={paymentDialogError
                      ? 'partial-payment-hint payment-dialog-error'
                      : 'partial-payment-hint'}
                    placeholder={`₹0.01–₹${grandTotal.toLocaleString()}`}
                  />
                  <div className="partial-payment-hint" id="partial-payment-hint">
                    {partialPaymentAmount && Number(partialPaymentAmount) > 0
                      ? `Balance after payment: ₹${Math.max(grandTotal - Number(partialPaymentAmount), 0).toLocaleString()}`
                      : `Leave blank to save the ₹${grandTotal.toLocaleString()} bill as unpaid.`}
                  </div>
                  {paymentDialogError && (
                    <p className="payment-dialog-error" id="payment-dialog-error" role="alert">
                      {paymentDialogError}
                    </p>
                  )}
                </div>

                <div className="payment-dialog-actions">
                  <button type="button" className="dialog-btn dialog-btn-secondary" onClick={() => handlePendingInvoiceDecision('cancel')}>
                    Cancel
                  </button>
                  <button type="button" className="dialog-btn dialog-btn-secondary" onClick={() => handlePendingInvoiceDecision('pending')}>
                    Save as unpaid
                  </button>
                  <button type="button" className="dialog-btn dialog-btn-primary" onClick={() => handlePendingInvoiceDecision('partial')}>
                    Create partial invoice
                  </button>
                </div>
              </>
            )}
            <div className="payment-screenshot-field">
              <label className="payment-screenshot-button" htmlFor="invoice-payment-screenshot">
                Upload payment screenshot
              </label>
              <input
                ref={paymentScreenshotInputRef}
                id="invoice-payment-screenshot"
                className="payment-screenshot-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-describedby="invoice-payment-screenshot-note"
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  if (file && (!PAYMENT_SCREENSHOT_TYPES.includes(file.type)
                    || file.size === 0
                    || file.size > MAX_PAYMENT_SCREENSHOT_SIZE)) {
                    setPaymentScreenshot(null);
                    event.target.value = '';
                    setPaymentScreenshotError('Choose a PNG, JPEG, or WebP image up to 5 MB.');
                    return;
                  }
                  setPaymentScreenshotError('');
                  setPaymentScreenshot(file);
                }}
              />
              <span id="invoice-payment-screenshot-note" className="payment-screenshot-note">
                {paymentScreenshot
                  ? `${paymentScreenshot.name} selected. Screenshot is not saved yet.`
                  : 'Optional · PNG, JPEG, or WebP · up to 5 MB'}
              </span>
              {paymentScreenshotError && (
                <span className="payment-screenshot-error" role="alert">{paymentScreenshotError}</span>
              )}
              {paymentScreenshotPreview && (
                <div className="payment-screenshot-preview">
                  <img src={paymentScreenshotPreview} alt="Selected payment screenshot" />
                  <button type="button" className="payment-screenshot-remove" onClick={clearPaymentScreenshot}>
                    Remove screenshot
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="billing-layout">
        {/* Left: Product selection + Customer */}
        <div className="billing-left">
          <div className="products-section">
            <div className="section-header">
              <h3>📦 Products ({filteredProducts.length})</h3>
              <div className="barcode-search-controls">
                <input
                  className="search-input"
                  placeholder="Search products or scan barcode..."
                  aria-label="Search products or scan barcode"
                  title="Scan a barcode and press Enter, or search by product name or code."
                  ref={productSearchInputRef}
                  value={searchProduct}
                  onChange={e => {
                    setSearchProduct(e.target.value);
                    setScannerTestNotice('');
                  }}
                  onKeyDown={handleProductSearchKeyDown}
                />
                <button
                  type="button"
                  className="scanner-test-button"
                  onClick={toggleScannerTestMode}
                  disabled={!isBillingWritable || isBarcodeLookupActive}
                  aria-pressed={isScannerTestMode}
                >
                  {isScannerTestMode ? 'Stop scanner test' : 'Test scanner'}
                </button>
              </div>
              {isScannerTestMode && (
                <p className="scanner-test-status" role="status" aria-live="polite">
                  {scannerTestNotice || 'Test mode is on. Scan a product; it will not be added to the cart.'}
                </p>
              )}
              {!pharmacyInventoryEnabled && productSearchLoading && (
                <p className="product-search-feedback" role="status">Searching the full catalog…</p>
              )}
              {!pharmacyInventoryEnabled && productSearchError && (
                <p className="product-search-feedback error" role="alert">{productSearchError}</p>
              )}
              {!pharmacyInventoryEnabled && normalizedProductSearch.length === 1 && (
                <p className="product-search-feedback">Type at least 2 characters to search the full catalog.</p>
              )}
            </div>
            <div className="products-grid">
              {productLoadError ? (
                <div className="product-load-error" role="alert">
                  <span>{productLoadError}</span>
                  <button type="button" className="product-load-retry" onClick={refreshProducts}>
                    Retry
                  </button>
                </div>
              ) : productSearchLoading && filteredProducts.length === 0 ? (
                <div className="no-products" role="status">Searching products…</div>
              ) : filteredProducts.length > 0 ? (
                filteredProducts.map(product => (
                  <div
                    key={product.id}
                    className={`product-card${isScannerTestMode ? ' scanner-test-product-disabled' : ''}`}
                    onClick={() => isBillingWritable && !isScannerTestMode && addToCart(product)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        if (isBillingWritable && !isScannerTestMode) addToCart(product);
                      }
                    }}
                    role="button"
                    tabIndex={isBillingWritable && !isScannerTestMode ? 0 : -1}
                    aria-disabled={!isBillingWritable || isScannerTestMode}
                  >
                    <div className="product-info">
                      <div className="product-card-topline">
                        <h4>{product.name}</h4>
                        {Number(product.salesCount ?? 0) > 0 && (
                          <span className="product-popular-tag">Popular</span>
                        )}
                      </div>
                      <p className="price-gst">
                        ₹{product.price.toLocaleString()}
                        {pharmacyInventoryEnabled && <span className="medical-billing-unit-label"> per {getInventoryUnit(product)}</span>}
                        {isGstBill && (
                          hasValidGstConfiguration(product)
                            ? taxPriceMode === TAX_PRICE_MODES.INCLUSIVE
                              ? ` (incl. ${product.gstRate}% ${isInterStateSupply ? 'IGST' : 'GST'})`
                              : ` + ${product.gstRate}% ${isInterStateSupply ? 'IGST' : 'GST'}`
                            : ` (${getGstConfigurationMessage(product)})`
                        )}
                        {Number(product.mrp ?? 0) > 0 && (
                          <span className="mrp-tag"> | MRP ₹{Number(product.mrp).toLocaleString()}{pharmacyInventoryEnabled ? ` per ${getInventoryUnit(product)}` : ''}</span>
                        )}
                      </p>
                      <small>
                        HSN: {product.hsn || 'Missing'}
                        {pharmacyInventoryEnabled
                          ? ' | Eligible batch stock is checked at invoice save'
                          : ` | Stock: ${product.stock}`}
                        {Number(product.salesCount ?? 0) > 0 ? ` | Sold: ${product.salesCount}` : ''}
                      </small>
                    </div>
                  </div>
                ))
              ) : (
                <div className="no-products">
                  {normalizedProductSearch
                    ? 'No matching product found. Try another name, SKU or barcode.'
                    : 'No products found'}
                </div>
              )}
            </div>
          </div>

          <div className="customer-section">
            <h3>👤 Customer Details</h3>
            <div className="customer-fields-grid">
              <div className="customer-name-field-wrap">
                <input
                  placeholder="Customer name"
                  aria-label="Customer name"
                  autoComplete="name"
                  value={customer.name}
                  onChange={e => {
                    const nextValue = e.target.value;
                    setCustomer({ ...customer, name: nextValue, gstin: '' });
                    setCustomerSelectionLocked(false);
                    if (!nextValue.trim()) {
                      setCustomerSuggestions([]);
                    }
                  }}
                  className="input-field"
                  disabled={!isBillingWritable}
                />
                {!customerSelectionLocked && customerSuggestions.length > 0 && (
                  <div className="customer-suggestions">
                    {customerSuggestions.map((suggestion) => (
                      <button
                        key={suggestion.key}
                        type="button"
                        className="customer-suggestion-item"
                        onClick={() => {
                          setCustomer({
                            name: suggestion.name,
                            phone: suggestion.phone || customer.phone,
                            email: suggestion.email || customer.email,
                            gstin: suggestion.gstin || '',
                            address: suggestion.address || customer.address,
                            state: normalizeIndianGstState(suggestion.state) || customer.state,
                            district: suggestion.district || '',
                            taluka: suggestion.taluka || '',
                            pincode: suggestion.pincode || '',
                          });
                          setCustomerSuggestions([]);
                          setCustomerSelectionLocked(true);
                        }}
                      >
                        <span className="customer-suggestion-name">{suggestion.name}</span>
                        {suggestion.phone && <span className="customer-suggestion-meta">{suggestion.phone}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                placeholder="Phone"
                aria-label="Customer phone"
                autoComplete="tel"
                inputMode="tel"
                value={customer.phone}
                onChange={e => setCustomer({ ...customer, phone: e.target.value, gstin: '' })}
                className="input-field"
                disabled={!isBillingWritable}
              />
              <input
                placeholder="Email (optional)"
                aria-label="Customer email (optional)"
                autoComplete="email"
                inputMode="email"
                value={customer.email}
                onChange={e => setCustomer({ ...customer, email: e.target.value })}
                className="input-field"
                disabled={!isBillingWritable}
              />
              {isGstBill && (
                <label className="place-of-supply-control" htmlFor="buyer-gstin">
                  <span>Buyer GSTIN (required for B2B)</span>
                  <input
                    id="buyer-gstin"
                    placeholder="15-character GSTIN"
                    autoComplete="off"
                    value={customer.gstin}
                    onChange={(event) => setCustomer({
                      ...customer,
                      gstin: event.target.value.replace(/\s+/g, '').slice(0, 15).toUpperCase(),
                    })}
                    className="input-field"
                    maxLength={15}
                    disabled={!isBillingWritable}
                  />
                  <small>Enter the registered buyer’s GSTIN for B2B. Leave blank only for an unregistered B2C consumer.</small>
                </label>
              )}
              <label className="place-of-supply-control" htmlFor="place-of-supply-state">
                <span>{isGstBill ? 'Place of supply *' : 'State (optional)'}</span>
                <select
                  id="place-of-supply-state"
                  value={placeOfSupplyState}
                  onChange={(event) => setCustomer({ ...customer, state: event.target.value })}
                  className="input-field"
                  required={isGstBill}
                  disabled={!isBillingWritable}
                >
                  <option value="">Select state</option>
                  {INDIAN_GST_STATES.map(({ code, name }) => (
                    <option key={code} value={code}>{name}</option>
                  ))}
                </select>
                {isGstBill && issuerStateCode && (
                  <small>Issuer: {INDIAN_GST_STATES.find(({ code }) => code === issuerStateCode)?.name || issuerStateCode}</small>
                )}
              </label>
              <details className="customer-address-details">
                <summary>
                  <span>Receipt address (optional)</span>
                  <small>Street, district, taluka and pincode</small>
                </summary>
                <div className="customer-address-fields">
                  <LocationComboBox
                    id="customer-district"
                    label="District"
                    value={customer.district}
                    options={placeOfSupplyState === '27' ? MAHARASHTRA_DISTRICTS : []}
                    placeholder="Type or select district"
                    onChange={(district) => setCustomer((current) => ({
                      ...current,
                      district,
                      taluka: MAHARASHTRA_TALUKAS_BY_DISTRICT[district]?.includes(current.taluka)
                        ? current.taluka
                        : '',
                    }))}
                    disabled={!isBillingWritable}
                  />
                  <LocationComboBox
                    id="customer-taluka"
                    label="Taluka"
                    value={customer.taluka}
                    options={placeOfSupplyState === '27'
                      ? MAHARASHTRA_TALUKAS_BY_DISTRICT[customer.district] || []
                      : []}
                    placeholder="Type or select taluka"
                    onChange={(taluka) => setCustomer((current) => ({ ...current, taluka }))}
                    disabled={!isBillingWritable}
                  />
                  <label className="customer-location-control" htmlFor="customer-pincode">
                    <span>Pincode (optional)</span>
                    <input
                      id="customer-pincode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength="6"
                      placeholder="Pincode"
                      value={customer.pincode}
                      onChange={(event) => setCustomer((current) => ({
                        ...current,
                        pincode: event.target.value.replace(/\D/g, ''),
                      }))}
                      className="input-field"
                      disabled={!isBillingWritable}
                    />
                  </label>
                  <textarea
                    placeholder="Street address (optional)"
                    aria-label="Street address (optional)"
                    autoComplete="street-address"
                    value={customer.address}
                    onChange={(event) => setCustomer({ ...customer, address: event.target.value })}
                    className="input-field receipt-address-input"
                    rows="2"
                    maxLength="500"
                    disabled={!isBillingWritable}
                  />
                </div>
              </details>
            </div>
          </div>
        </div>

        {/* Right: Cart + Payment */}
        <div className="billing-right" id="billing-cart">
          <div className="cart-section">
            <h3>🛒 Cart ({cart.length} products{pharmacyInventoryEnabled ? '' : ` · ${cartQuantity} units`})</h3>
            <form
              className="cart-promo-entry"
              onSubmit={(event) => {
                event.preventDefault();
                applyPromoCode(promoCodeInput);
              }}
            >
              <label htmlFor="billing-promo-code">Promo code (optional)</label>
              <div className="cart-promo-controls">
                <input
                  id="billing-promo-code"
                  type="text"
                  ref={promoCodeInputRef}
                  value={promoCodeInput}
                  onChange={(event) => {
                    setPromoCodeInput(event.target.value.toUpperCase());
                    setPromoCodeError('');
                  }}
                  placeholder="Enter customer’s code"
                  autoComplete="off"
                  maxLength={32}
                  disabled={!isBillingWritable || promoCodeApplying}
                  aria-describedby={promoCodeError
                    ? 'billing-promo-help billing-promo-error'
                    : 'billing-promo-help'}
                />
                <button type="submit" disabled={!isBillingWritable || promoCodeApplying || !promoCodeInput.trim()}>
                  {promoCodeApplying ? 'Checking…' : 'Apply code'}
                </button>
              </div>
              <small id="billing-promo-help">
                Have a code? Apply it here; its eligible item is added if needed. Leave blank to continue without a discount.
              </small>
              {promoCodeError && <p className="cart-promo-error" id="billing-promo-error" role="alert">{promoCodeError}</p>}
            </form>
            {cart.some((item) => item.appliedOffer) && (
              <div className="cart-applied-offers" role="status" aria-label="Offers applied to this bill">
                <strong>Offer applied to this bill</strong>
                {cart.filter((item) => item.appliedOffer).map((item) => (
                  <div className="cart-applied-offer-entry" key={`offer-${item.id}`}>
                    <span>
                            {item.name}
                            {item.appliedOffer.promoCode ? ` · ${item.appliedOffer.promoCode}` : ''}
                            {` · save ₹${(Number(item.appliedOffer.discountAmount) * Number(item.qty || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} on this bill`}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAppliedOffer(item.id)}
                      disabled={!isBillingWritable}
                      aria-label={`Remove offer from ${item.name}`}
                    >
                      Remove offer
                    </button>
                  </div>
                ))}
              </div>
            )}
            <p className="cart-live-notice" aria-live="polite">{cartNotice}</p>
            <div className="cart-items" ref={cartItemsRef} aria-label="Cart items">
              {cart.length === 0 ? (
                <p className="cart-empty-state">Your cart is empty. Select a product to get started.</p>
              ) : cart.map(item => {
                const taxSummary = getItemTaxSummary(item);
                const lineTaxSummary = getItemTaxSummary(item, item.qty);
                const itemTotalWithGst = lineTaxSummary.itemTotal;
                const hasGstConfiguration = hasValidGstConfiguration(item);
                const batchDetails = pharmacyInventoryEnabled ? getInvoiceBatchDetails(item) : '';
                
                return (
                  <div
                    key={item.id}
                    className="cart-item"
                    ref={(element) => {
                      if (element) cartItemRefs.current.set(item.id, element);
                      else cartItemRefs.current.delete(item.id);
                    }}
                  >
                    <div className="cart-item-left">
                      <h4>{item.name}</h4>
                      <div className="cart-price-row">
                        <label className="cart-unit-price">
                          <span>{pharmacyInventoryEnabled ? `Price per ${getInventoryUnit(item)}` : 'Unit price'}</span>
                          <span className="cart-unit-price-control">
                            ₹
                            <input
                              type="number"
                              className="cart-price-input"
                              min="0.01"
                              step="0.01"
                              value={cartPriceDrafts[item.id] ?? String(item.price)}
                              aria-label={`${pharmacyInventoryEnabled ? `Price per ${getInventoryUnit(item)}` : 'Unit price'} for ${item.name}`}
                              disabled={!isBillingWritable}
                              onChange={(event) => setCartPriceDrafts((drafts) => ({
                                ...drafts,
                                [item.id]: event.target.value,
                              }))}
                              onBlur={(event) => commitCartPrice(item.id, event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  event.currentTarget.blur();
                                }
                              }}
                            />
                          </span>
                        </label>
                        {isGstBill ? (
                          <span className="gst-equation">
                            {!hasGstConfiguration
                              ? getGstConfigurationMessage(item)
                              : taxPriceMode === TAX_PRICE_MODES.INCLUSIVE
                                ? `${taxSummary.gstRate}% ${isInterStateSupply ? 'IGST' : 'GST'} included`
                                : `+ ${taxSummary.gstRate}% ${isInterStateSupply ? 'IGST' : 'GST'}`}
                          </span>
                        ) : null}
                        <span className="item-total-equation">
                          = ₹{itemTotalWithGst.toLocaleString('en-IN', {minimumFractionDigits: 2})}
                        </span>
                      </div>
                      {item.appliedOffer && (
                        <p className="cart-applied-offer-label">
                          Offer applied · save ₹{Number(item.appliedOffer.discountAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per unit
                        </p>
                      )}
                      <p className="qty-text">
                        Qty: {pharmacyInventoryEnabled ? formatQuantityWithUnit(item.qty, getInventoryUnit(item)) : item.qty}
                        {pharmacyInventoryEnabled
                          ? ' | Eligible batch stock checked when invoiced'
                          : ` | Stock: ${item.stock}`}
                      </p>
                      {batchDetails && (
                        <p className="medical-billing-batch-details">{batchDetails}</p>
                      )}
                    </div>
                    <div className="cart-item-right">
                      <div className="qty-controls">
                        <button onClick={() => updateQty(item.id, item.qty - 1)} disabled={!isBillingWritable}>-</button>
                        <input
                          className="quantity-input"
                          type="number"
                          min="0"
                          max={pharmacyInventoryEnabled ? undefined : item.stock}
                          step="1"
                          value={quantityDrafts[item.id] ?? String(item.qty)}
                          onChange={(event) => setQuantityDrafts(currentDrafts => ({
                            ...currentDrafts,
                            [item.id]: event.target.value,
                          }))}
                          onBlur={(event) => commitQuantity(item.id, event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                          aria-label={`Quantity${pharmacyInventoryEnabled ? ` (${getInventoryUnit(item)})` : ''} of ${item.name}`}
                          disabled={!isBillingWritable}
                        />
                        <button onClick={() => updateQty(item.id, item.qty + 1)} disabled={!isBillingWritable}>+</button>
                        <button className="remove" onClick={() => removeFromCart(item.id)} disabled={!isBillingWritable}>✕</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="totals" aria-live="polite" aria-atomic="true">
              {itemsMissingGstConfiguration.length > 0 && (
                <p className="tax-setup-warning" role="alert">
                  {itemsMissingGstConfiguration.map((item) => `${item.name}: ${getGstConfigurationMessage(item)}.`).join(' ')}
                </p>
              )}
              {missingPlaceOfSupplyState && (
                <p className="tax-setup-warning" role="alert">Select the buyer’s place-of-supply state before creating a GST invoice.</p>
              )}
              {missingIssuerState && (
                <p className="tax-setup-warning" role="alert">Set the selected issuer’s state or configure a valid GSTIN before creating a GST invoice.</p>
              )}
              <div className="total-row">
                <span>{taxPriceMode === TAX_PRICE_MODES.INCLUSIVE && isGstBill ? 'Taxable subtotal:' : 'Subtotal:'}</span>
                <span>₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              {isGstBill && (
                <div className="total-row gst-row">
                  <span>{gstSummaryLabel}:</span>
                  <span>₹{gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              )}
              <div className="grand-total">
                <span>Grand Total:</span>
                <span>₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            </div>

            {hasStoreGstRegistration ? (
              <button
                type="button"
                className={`bill-type-toggle ${isGstBill ? 'gst' : 'non-gst'}`}
                onClick={() => {
                  if (!isBillingWritable) return;
                  const nextBillType = isGstBill ? BILL_TYPES.NON_GST : BILL_TYPES.GST;
                  setBillType(nextBillType);
                  if (nextBillType === BILL_TYPES.GST && !canIssueOrganizationGstInvoice) {
                    setIssuerType('STORE');
                  }
                }}
                aria-label={`Switch to ${isGstBill ? 'Non-GST' : 'GST'} billing`}
                aria-pressed={isGstBill}
                disabled={!isBillingWritable}
              >
                <span className="toggle-track">
                  <span className="toggle-thumb" />
                </span>
                <span className="toggle-label">{isGstBill ? 'GST' : 'Non-GST'}</span>
              </button>
            ) : (
              <p className="invoice-issuer-hint" role="status">
                {gstRegistrationReady
                  ? 'GST billing is unavailable because this store has no valid GSTIN. Add the store’s actual GSTIN under Profile > Shop identity & documents, save it, then return here. Non-GST bills remain available.'
                  : 'Checking the store GST registration...'}
              </p>
            )}

            {isGstBill && (
              <fieldset className="tax-price-mode-control" disabled={!isBillingWritable}>
                <legend>GST price setting</legend>
                <label>
                  <input
                    type="radio"
                    name="tax-price-mode"
                    value={TAX_PRICE_MODES.EXCLUSIVE}
                    checked={taxPriceMode === TAX_PRICE_MODES.EXCLUSIVE}
                    onChange={() => setTaxPriceMode(TAX_PRICE_MODES.EXCLUSIVE)}
                  />
                  Add GST to price
                </label>
                <label>
                  <input
                    type="radio"
                    name="tax-price-mode"
                    value={TAX_PRICE_MODES.INCLUSIVE}
                    checked={taxPriceMode === TAX_PRICE_MODES.INCLUSIVE}
                    onChange={() => setTaxPriceMode(TAX_PRICE_MODES.INCLUSIVE)}
                  />
                  Price includes GST
                </label>
              </fieldset>
            )}

            <div className="invoice-issuer-control">
              <label htmlFor="invoice-issuer">Invoice issued by</label>
              <select
                id="invoice-issuer"
                value={issuerType}
                onChange={(event) => setIssuerType(event.target.value)}
                className="payment-select"
                disabled={!isBillingWritable}
              >
                <option value="STORE">Store — {shopDisplayName}</option>
                <option
                  value="ORGANIZATION"
                  disabled={
                    isGstBill
                      ? !canIssueOrganizationGstInvoice
                      : !canIssueOrganizationInvoice
                  }
                >
                  {assignedOrganizationName
                    ? `Organization — ${assignedOrganizationName}`
                    : issuerProfileReady
                      ? 'Organization — no organization assigned'
                      : 'Organization — loading assignment'}
                </option>
              </select>
              {isGstBill && assignedOrganizationName && !canIssueOrganizationGstInvoice && (
                <small className="invoice-issuer-hint">
                  Organization-issued GST invoices require the assigned organization’s GSTIN and address.
                </small>
              )}
              {resolvingIssuerProfile && (
                <small className="invoice-issuer-hint" role="status">
                  Checking the selected issuer’s tax registration...
                </small>
              )}
              {!issuerProfileReady && (
                <small className="invoice-issuer-hint">
                  Organization invoicing is unavailable until the store assignment is verified.
                </small>
              )}
            </div>

            <div className="payment-section">
              {invoiceRecoveryInvoiceNo && (
                <div className="invoice-recovery-warning" role="alert">
                  <p>
                    Invoice {invoiceRecoveryInvoiceNo} may already be saved. Check invoice history before retrying to avoid a duplicate; confirm payment separately if the invoice was saved.
                  </p>
                  <div className="invoice-recovery-actions">
                    <button
                      type="button"
                      onClick={() => {
                        clearInvoiceRecoveryRequired();
                        setCartWithRef([]);
                        setPromoCodeInput('');
                        setPromoCodeError('');
                        setCustomer({
                          name: '',
                          phone: '',
                          email: '',
                          gstin: '',
                          address: '',
                          state: '',
                          district: '',
                          taluka: '',
                          pincode: '',
                        });
                      }}
                    >
                      Invoice was saved - clear cart
                    </button>
                    <button type="button" onClick={clearInvoiceRecoveryRequired}>
                      I verified no invoice was saved
                    </button>
                  </div>
                </div>
              )}
              <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="payment-select" disabled={!isBillingWritable}>
                <option>UPI (PhonePe/GPay)</option>
                <option>Card</option>
                <option>Cash</option>
                <option>Wallet</option>
              </select>
              <div className={`payment-status-pill ${paymentStatus === 'paid' ? 'paid' : paymentStatus === 'partial' ? 'partial' : 'pending'}`}>
                {paymentStatus === 'paid' ? 'Payment: Paid' : paymentStatus === 'partial' ? 'Payment: Partial' : 'Payment: Pending'}
              </div>
              <button className="pay-btn primary" onClick={generateInvoice} disabled={!isBillingWritable || cart.length === 0 || isSubmittingInvoice || resolvingIssuerProfile || promoCodeApplying || isBarcodeLookupActive || Boolean(invoiceRecoveryInvoiceNo)}>
                {resolvingIssuerProfile
                  ? 'Checking issuer...'
                  : isSubmittingInvoice
                    ? 'Saving invoice...'
                    : promoCodeApplying
                      ? 'Checking code...'
                      : isBarcodeLookupActive
                        ? 'Looking up product...'
                        : invoiceRecoveryInvoiceNo
                          ? 'Resolve the previous invoice first'
                        : `Create invoice · ₹${grandTotal.toLocaleString()}`}
              </button>
            </div>
          </div>
        </div>
      </div>
      <a
        className="mobile-cart-shortcut"
        href="#billing-cart"
        aria-label={`View cart with ${cart.length} products, ${cartQuantity} units, total ₹${grandTotal.toLocaleString('en-IN')}`}
      >
        <span className="mobile-cart-count">
          <strong>Cart ({cart.length})</strong>
          <small>{cartQuantity} units</small>
        </span>
        <strong>₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
        <span className="mobile-cart-action">View cart ↓</span>
      </a>
    </div>
  );
};

export default BillingPage;
