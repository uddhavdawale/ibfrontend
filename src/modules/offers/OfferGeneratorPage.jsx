import React, { useEffect, useMemo, useState } from 'react';
import {
  buildOfferMessage,
  calculateOfferPrice,
  getEligibleOfferProducts,
  normalizeOfferProduct,
  readOffersEnabled,
  writeOffersEnabled,
} from './offerGeneratorUtils.js';
import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { openWhatsAppChat } from '../../utils/whatsapp.js';
import './OfferGeneratorPage.css';

const getLocalDateValue = (date) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
  return localDate.toISOString().slice(0, 10);
};

const getDefaultEndDate = () => {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return getLocalDateValue(date);
};

const formatCurrency = (value) => `₹${Number(value).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

const OfferGeneratorPage = ({
  products = [],
  storeName = '',
  scopeId = '',
  loading = false,
  onRetryProducts,
  onApplyOffer,
}) => {
  const [preferenceScopeId] = useState(scopeId);
  const [offersEnabled, setOffersEnabled] = useState(false);
  const [preferenceReady, setPreferenceReady] = useState(false);
  const [productId, setProductId] = useState('');
  const [activeView, setActiveView] = useState('offers');
  const [productSearch, setProductSearch] = useState('');
  const [productSearchResults, setProductSearchResults] = useState([]);
  const [discoveredProducts, setDiscoveredProducts] = useState([]);
  const [productSearchLoading, setProductSearchLoading] = useState(false);
  const [productSearchError, setProductSearchError] = useState('');
  const [productSearchHasMore, setProductSearchHasMore] = useState(false);
  const [productSearchRetry, setProductSearchRetry] = useState(0);
  const [discountType, setDiscountType] = useState('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [maxRedemptions, setMaxRedemptions] = useState('');
  const [startsOn, setStartsOn] = useState(() => getLocalDateValue(new Date()));
  const [endsOn, setEndsOn] = useState(getDefaultEndDate);
  const [savedOffer, setSavedOffer] = useState(null);
  const [savedOffers, setSavedOffers] = useState([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [savingOffer, setSavingOffer] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setPreferenceReady(false);
    try {
      setOffersEnabled(readOffersEnabled(window.localStorage, preferenceScopeId));
      setError('');
    } catch (preferenceError) {
      setOffersEnabled(false);
      setError(preferenceError.message || 'Offer settings could not be read in this browser.');
    } finally {
      setPreferenceReady(true);
    }
  }, [preferenceScopeId]);

  useEffect(() => {
    if (!preferenceReady || !offersEnabled) return undefined;
    let active = true;
    const loadOffers = async () => {
      setOffersLoading(true);
      try {
        const response = await apiFetch(API_ENDPOINTS.offers(0, 100));
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || payload?.detail || payload?.error || `Offers could not be loaded (${response.status}).`);
        }
        if (active) {
          setSavedOffers(Array.isArray(payload?.content) ? payload.content : []);
          setError('');
        }
      } catch (loadError) {
        if (active) setError(loadError.message || 'Saved offers could not be loaded.');
      } finally {
        if (active) setOffersLoading(false);
      }
    };
    loadOffers();
    return () => {
      active = false;
    };
  }, [preferenceReady, offersEnabled]);

  useEffect(() => {
    const query = productSearch.trim();
    if (!preferenceReady || !offersEnabled || query.length < 2) {
      setProductSearchResults([]);
      setProductSearchLoading(false);
      setProductSearchError('');
      setProductSearchHasMore(false);
      return undefined;
    }

    let active = true;
    setProductSearchLoading(true);
    setProductSearchError('');
    setProductSearchResults([]);
    setProductSearchHasMore(false);
    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await apiFetch(API_ENDPOINTS.productsPage(0, 200, query));
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload?.message || payload?.detail || payload?.error || `Inventory search failed (${response.status}).`);
        }
        const page = payload?.data || payload;
        const results = Array.isArray(page?.content)
          ? page.content
          : Array.isArray(page?.products)
            ? page.products
            : Array.isArray(page)
              ? page
              : [];
        const normalizedResults = results
          .map(normalizeOfferProduct)
          .filter(Boolean);
        if (active) {
          setProductSearchResults(normalizedResults);
          setProductSearchHasMore(Number(page?.totalPages ?? page?.page?.totalPages ?? 1) > 1);
          setDiscoveredProducts((currentProducts) => {
            const byId = new Map(currentProducts.map((product) => [String(product.id), product]));
            normalizedResults.forEach((product) => {
              if (product.id !== undefined && product.id !== null) {
                byId.set(String(product.id), product);
              }
            });
            return [...byId.values()];
          });
        }
      } catch (searchError) {
        if (active) {
          setProductSearchResults([]);
          setProductSearchError(searchError.message || 'Inventory search failed.');
        }
      } finally {
        if (active) setProductSearchLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [offersEnabled, preferenceReady, productSearch, productSearchRetry]);

  const catalogProducts = useMemo(() => {
    const byId = new Map();
    [...products, ...discoveredProducts].forEach((product) => {
      const normalized = normalizeOfferProduct(product);
      if (normalized?.id !== undefined && normalized?.id !== null) {
        byId.set(String(normalized.id), normalized);
      }
    });
    return [...byId.values()];
  }, [products, discoveredProducts]);

  const eligibleProducts = useMemo(
    () => getEligibleOfferProducts(catalogProducts),
    [catalogProducts],
  );
  const searchTerm = productSearch.trim().toLocaleLowerCase();
  const matchingProducts = searchTerm
    ? eligibleProducts.filter((product) => (
      product.name.toLocaleLowerCase().includes(searchTerm)
      || product.sku.toLocaleLowerCase().includes(searchTerm)
    ))
    : eligibleProducts;

  useEffect(() => {
    if (!eligibleProducts.length) {
      setProductId('');
      return;
    }
    if (!eligibleProducts.some((product) => String(product.id) === String(productId))) {
      setProductId(String(eligibleProducts[0].id));
    }
  }, [eligibleProducts, productId]);

  const selectedProduct = eligibleProducts.find((product) => String(product.id) === String(productId));
  const pickerProducts = selectedProduct
    && !matchingProducts.some((product) => String(product.id) === String(selectedProduct.id))
    ? [selectedProduct, ...matchingProducts]
    : matchingProducts;
  const matchingSearchResults = productSearchResults.filter((product) => (
    Number(product.price) > 0
    && Number(product.qty) > 0
    && (
      product.name.toLocaleLowerCase().includes(searchTerm)
      || product.sku.toLocaleLowerCase().includes(searchTerm)
    )
  ));
  const pricing = selectedProduct
    ? calculateOfferPrice({
      price: selectedProduct.price,
      discountType,
      discountValue,
    })
    : { valid: false, error: 'Choose an in-stock product with a selling price to preview an offer.' };
  const today = getLocalDateValue(new Date());
  const validityError = !startsOn || !endsOn
    ? 'Choose both a start date and an end date.'
    : Number.isNaN(new Date(`${startsOn}T00:00:00`).getTime())
      || Number.isNaN(new Date(`${endsOn}T00:00:00`).getTime())
      ? 'Enter valid offer dates.'
      : startsOn < today
        ? 'The start date cannot be in the past.'
        : startsOn > endsOn
          ? 'The end date must be on or after the start date.'
          : '';
  const usageLimitError = maxRedemptions
    && (!Number.isInteger(Number(maxRedemptions)) || Number(maxRedemptions) < 1)
    ? 'Set the usage limit to a positive whole number.'
    : '';
  const promoCodeMatchesOffer = Boolean(
    savedOffer
    && pricing.valid
    && !validityError
    && selectedProduct
    && String(savedOffer.productId) === String(selectedProduct.id)
    && Number(savedOffer.originalPrice) === pricing.originalPrice
    && Number(savedOffer.offerPrice) === pricing.offerPrice
    && savedOffer.discountType === (discountType === 'percent' ? 'PERCENTAGE' : 'FIXED_AMOUNT')
    && Number(savedOffer.discountValue) === Number((Number(discountValue) || 0).toFixed(2))
    && Number(savedOffer.maxRedemptions ?? 0) === Number(maxRedemptions || 0)
    && savedOffer.startsOn === startsOn
    && savedOffer.endsOn === endsOn,
  );
  const promoCode = promoCodeMatchesOffer ? savedOffer.code : '';
  const offerMessage = pricing.valid && !validityError
    ? buildOfferMessage({
      storeName,
      productName: selectedProduct.name,
      offerPrice: pricing.offerPrice,
      discountAmount: pricing.discountAmount,
      startsOn,
      endsOn,
      promoCode: promoCodeMatchesOffer ? promoCode : '',
    })
    : '';
  const isSavedOfferActive = (offer) => Boolean(
    offer?.active && offer.startsOn && offer.endsOn
    && today >= offer.startsOn && today <= offer.endsOn
    && (offer.maxRedemptions == null || Number(offer.redemptionCount) < Number(offer.maxRedemptions)),
  );

  const handleOptIn = (enabled) => {
    try {
      writeOffersEnabled(window.localStorage, preferenceScopeId, enabled);
      setOffersEnabled(enabled);
      setNotice(enabled ? 'Offers are now enabled for this store on this device.' : 'Offers are turned off.');
      setError('');
    } catch (preferenceError) {
      setError(preferenceError.message || 'Offer settings could not be saved in this browser.');
    }
  };

  const copyText = async (text, successMessage) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard access is unavailable.');
      }
      setNotice(successMessage);
      setError('');
    } catch {
      let field;
      try {
        field = document.createElement('textarea');
        field.value = text;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        if (!document.execCommand('copy')) throw new Error('Copy command was rejected.');
        setNotice(successMessage);
        setError('');
      } catch {
        setError('Could not copy the offer. Select the preview text and copy it manually.');
      } finally {
        if (field?.parentNode) field.parentNode.removeChild(field);
      }
    }
  };

  const copyOffer = () => copyText(
    offerMessage,
    'Offer text copied. Paste it into your message or social post.',
  );

  const createOffer = async () => {
    if (!selectedProduct || !pricing.valid || validityError || usageLimitError || savingOffer) return;
    setSavingOffer(true);
    try {
      const response = await apiFetch(API_ENDPOINTS.offerCreate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${selectedProduct.name} offer`,
          productId: selectedProduct.id,
          discountType: discountType === 'percent' ? 'PERCENTAGE' : 'FIXED_AMOUNT',
          discountValue: Number((Number(discountValue) || 0).toFixed(2)),
          startsOn,
          endsOn,
          maxRedemptions: maxRedemptions ? Number(maxRedemptions) : null,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.detail || payload?.error || `Offer could not be saved (${response.status}).`);
      }
      const createdOffer = payload?.data || payload;
      setSavedOffer(createdOffer);
      setSavedOffers((offers) => [createdOffer, ...offers.filter((offer) => offer.id !== createdOffer.id)]);
      setActiveView('codes');
      setNotice(`Offer saved. Promo code ${createdOffer.code} is ready to use.`);
      setError('');
    } catch (generationError) {
      setError(generationError.message || 'Promo code could not be saved.');
    } finally {
      setSavingOffer(false);
    }
  };

  const copyPromoCode = () => {
    if (!promoCodeMatchesOffer) return;
    copyText(promoCode, 'Promo code copied.');
  };

  const shareOffer = () => {
    if (!offerMessage || !promoCodeMatchesOffer) return;
    openWhatsAppChat('', offerMessage);
  };

  const applyOffer = () => {
    if (!promoCodeMatchesOffer || !isSavedOfferActive(savedOffer) || !onApplyOffer) return;
    onApplyOffer({ ...savedOffer, promoCode: savedOffer.code });
  };

  const deactivateOffer = async (offer) => {
    try {
      const response = await apiFetch(API_ENDPOINTS.offerDeactivate(offer.id), { method: 'POST' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.detail || payload?.error || `Offer could not be deactivated (${response.status}).`);
      }
      const updatedOffer = payload?.data || payload;
      setSavedOffers((offers) => offers.map((item) => item.id === updatedOffer.id ? updatedOffer : item));
      if (savedOffer?.id === updatedOffer.id) setSavedOffer(updatedOffer);
      setNotice(`Promo code ${updatedOffer.code} has been deactivated.`);
      setError('');
    } catch (deactivationError) {
      setError(deactivationError.message || 'Offer could not be deactivated.');
    }
  };

  if (!preferenceReady) {
    return <div className="offer-page" role="status">Loading offer settings…</div>;
  }

  if (!offersEnabled) {
    return (
      <section className="offer-page" aria-labelledby="offer-page-title">
        <div className="offer-optin-card">
          <div className="offer-eyebrow">Optional store tool</div>
          <h1 id="offer-page-title">Create offers customers notice</h1>
          <p>Build a product offer, see the price update live, save a redeemable code, share it with customers, or apply it at Billing.</p>
          <ul>
            <li>Use your current in-stock product prices</li>
            <li>Preview percentage or fixed-amount discounts instantly</li>
            <li>Share the finished offer through WhatsApp</li>
          </ul>
          <button type="button" className="offer-primary-button" onClick={() => handleOptIn(true)}>
            Enable offers for this store
          </button>
          <p className="offer-privacy-note">Enabling this tool does not change product prices. Codes are used only when applied to a bill and remain active until their date expires or you deactivate them.</p>
          {error && <p className="offer-error" role="alert">{error}</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="offer-page" aria-labelledby="offer-page-title">
      <header className="offer-header">
        <div>
          <div className="offer-eyebrow">Offer studio</div>
          <h1 id="offer-page-title">Offers &amp; promo codes</h1>
          <p>An offer defines the discount and dates. Its promo code is the customer-facing key used to redeem it.</p>
        </div>
        <button type="button" className="offer-text-button" onClick={() => handleOptIn(false)}>
          Turn off offers
        </button>
      </header>

      <nav className="offer-view-tabs" aria-label="Offer tools">
        <button
          type="button"
          className={`offer-view-tab${activeView === 'offers' ? ' active' : ''}`}
          aria-pressed={activeView === 'offers'}
          onClick={() => setActiveView('offers')}
        >
          Offers
        </button>
        <button
          type="button"
          className={`offer-view-tab${activeView === 'codes' ? ' active' : ''}`}
          aria-pressed={activeView === 'codes'}
          onClick={() => setActiveView('codes')}
        >
          Promo codes <span className="offer-tab-count" aria-hidden="true">{savedOffers.length}</span>
        </button>
      </nav>

      {activeView === 'offers' ? (
      <div className="offer-workspace">
        <form className="offer-form-card" onSubmit={(event) => event.preventDefault()}>
          <label className="offer-field">
            <span>Find inventory product</span>
            <input
              type="search"
              value={productSearch}
              onChange={(event) => setProductSearch(event.target.value)}
              placeholder="Search by product name or SKU"
              autoComplete="off"
            />
            <small>Search the full store inventory, including products beyond the initial list.</small>
          </label>

          <label className="offer-field">
            <span>Product</span>
            <select
              value={productId}
              onChange={(event) => setProductId(event.target.value)}
              disabled={loading || pickerProducts.length === 0}
            >
              {pickerProducts.length === 0
                ? <option value="">{productSearchLoading ? 'Searching inventory…' : 'No eligible products'}</option>
                : pickerProducts.map((product) => (
                  <option key={product.id} value={String(product.id)}>
                    {String(product.id) === String(selectedProduct?.id)
                      && !matchingProducts.some((match) => String(match.id) === String(product.id))
                      ? `${product.name} · current selection`
                      : `${product.name} · ${formatCurrency(product.price)}`}
                  </option>
                ))}
            </select>
            {loading && <small>Loading your products…</small>}
            {productSearchLoading && <small role="status">Searching store inventory…</small>}
            {productSearchError && (
              <small className="offer-error" role="alert">
                {productSearchError}{' '}
                <button
                  type="button"
                  className="offer-inline-button"
                  onClick={() => setProductSearchRetry((attempt) => attempt + 1)}
                >
                  Retry search
                </button>
              </small>
            )}
            {productSearchHasMore && !productSearchLoading && (
              <small role="status">Showing the first 200 matches. Refine the name or SKU to narrow the results.</small>
            )}
            {searchTerm.length === 1 && matchingProducts.length === 0 && (
              <small role="status">Type at least 2 characters to search the full inventory.</small>
            )}
            {searchTerm.length >= 2 && !productSearchLoading && !productSearchError && matchingProducts.length === 0 && (
              <small role="status">No matching product with a valid selling price and available stock. Check the product in Inventory or try another name or SKU.</small>
            )}
            {!loading && !productSearchLoading && eligibleProducts.length === 0 && !productSearchError && (
              <small>
                Only products with a valid selling price and available stock can be offered.
                {onRetryProducts && <> <button type="button" className="offer-inline-button" onClick={onRetryProducts}>Refresh products</button></>}
              </small>
            )}
            {searchTerm.length >= 2 && !productSearchLoading && !productSearchError && matchingSearchResults.length > 0 && (
              <small role="status">{matchingSearchResults.length} eligible match{matchingSearchResults.length === 1 ? '' : 'es'} found in inventory.</small>
            )}
          </label>

          <fieldset className="offer-discount-field">
            <legend>Discount type</legend>
            <label>
              <input
                type="radio"
                name="offer-discount-type"
                value="percent"
                checked={discountType === 'percent'}
                onChange={() => setDiscountType('percent')}
              />
              Percentage
            </label>
            <label>
              <input
                type="radio"
                name="offer-discount-type"
                value="amount"
                checked={discountType === 'amount'}
                onChange={() => setDiscountType('amount')}
              />
              Fixed amount
            </label>
          </fieldset>

          <label className="offer-field">
            <span>{discountType === 'percent' ? 'Discount (%)' : 'Discount per unit (₹)'}</span>
            <input
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              max={discountType === 'percent'
                ? '99.99'
                : Math.max(Number(selectedProduct?.price || 0) - 0.01, 0).toFixed(2)}
              value={discountValue}
              onChange={(event) => setDiscountValue(event.target.value)}
            />
          </label>

          <div className="offer-date-grid">
            <label className="offer-field">
              <span>Starts on</span>
              <input type="date" min={today} value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
            </label>
            <label className="offer-field">
              <span>Ends on</span>
              <input type="date" min={startsOn || today} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </label>
          </div>
          <label className="offer-field">
            <span>Maximum redemptions (optional)</span>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={maxRedemptions}
              onChange={(event) => setMaxRedemptions(event.target.value)}
              aria-describedby="offer-usage-help"
            />
            <small id="offer-usage-help">Leave blank for unlimited uses. The server counts successful invoices.</small>
            {usageLimitError && <small className="offer-error" role="alert">{usageLimitError}</small>}
          </label>
          <div className="offer-code-field">
            <label className="offer-field" htmlFor="offer-promo-code">
              <span>Linked promo code</span>
              <input
                id="offer-promo-code"
                type="text"
                value={promoCode}
                placeholder={savedOffer ? 'Offer details changed; save this offer again' : 'Generated when you save the offer'}
                readOnly
                aria-describedby="offer-code-help"
              />
            </label>
            <div className="offer-code-actions">
              <button
                type="button"
                className="offer-primary-button"
                onClick={createOffer}
                disabled={!selectedProduct || !pricing.valid || Boolean(validityError) || Boolean(usageLimitError) || savingOffer}
              >
                {savingOffer ? 'Saving offer…' : 'Save offer'}
              </button>
              {promoCodeMatchesOffer && (
                <button type="button" className="offer-text-button" onClick={copyPromoCode}>
                  Copy code
                </button>
              )}
            </div>
            <small id="offer-code-help">
              Saving creates one promo code linked to this offer. Manage, share, or deactivate codes in the Promo codes tab.
            </small>
          </div>
          <p className="offer-form-hint">Applying an active code adds its product to Billing at the server-validated offer price. Check the updated tax and total before saving.</p>
        </form>

        <aside className="offer-preview-column" aria-live="polite">
          <div className="offer-preview-card">
            <div className="offer-preview-banner">A little something for you</div>
            <div className="offer-preview-content">
              <div className="offer-preview-store">{storeName || 'Your store'}</div>
              <div className="offer-preview-tag">LIMITED-TIME OFFER</div>
              {selectedProduct && (
                <>
                  <h2>{selectedProduct.name}</h2>
                  {pricing.valid ? (
                    <>
                      <div className="offer-price-line">
                        <strong>{formatCurrency(pricing.offerPrice)}</strong>
                        <del>{formatCurrency(pricing.originalPrice)}</del>
                      </div>
                      <p className="offer-saving">Save {formatCurrency(pricing.discountAmount)}</p>
                    </>
                  ) : <p className="offer-error" role="alert">{pricing.error}</p>}
                </>
              )}
              {validityError && <p className="offer-error" role="alert">{validityError}</p>}
              {startsOn && endsOn && !validityError && (
                <p className="offer-validity">Valid {formatDate(startsOn)} – {formatDate(endsOn)}</p>
              )}
              {promoCodeMatchesOffer && <p className="offer-preview-code">Promo code: {promoCode}</p>}
              {!selectedProduct && <p className="offer-empty-preview">Choose an available product to see your offer.</p>}
            </div>
          </div>

          <div className="offer-share-card">
            <h2>Ready-to-share message</h2>
            {offerMessage
              ? <p className="offer-share-message">{offerMessage}</p>
              : <p className="offer-share-message offer-empty-preview">Your message will appear here when the offer details are valid.</p>}
            <div className="offer-actions">
              <button
                type="button"
                className="offer-primary-button"
                onClick={applyOffer}
                disabled={!promoCodeMatchesOffer || !isSavedOfferActive(savedOffer) || !onApplyOffer}
              >
                Apply to bill
              </button>
              <button type="button" className="offer-primary-button" onClick={shareOffer} disabled={!offerMessage || !promoCodeMatchesOffer}>
                Share on WhatsApp
              </button>
              <button type="button" className="offer-secondary-button" onClick={copyOffer} disabled={!offerMessage || !promoCodeMatchesOffer}>
                Copy message
              </button>
            </div>
            {offerMessage && promoCodeMatchesOffer && !isSavedOfferActive(savedOffer) && (
              <p className="offer-form-hint" role="status">
                This offer can be applied to a bill between {formatDate(startsOn)} and {formatDate(endsOn)}.
              </p>
            )}
          </div>
        </aside>
      </div>
      ) : (
        <section className="offer-codes-view" aria-labelledby="promo-codes-heading">
          <header className="offer-codes-header">
            <div>
              <h2 id="promo-codes-heading">Promo codes</h2>
              <p>Each code is linked to one offer. Copy or share it with customers, apply it at Billing, or deactivate the offer.</p>
            </div>
            <button type="button" className="offer-primary-button" onClick={() => setActiveView('offers')}>
              Create an offer
            </button>
          </header>
          <div className="offer-share-card offer-saved-list">
            {offersLoading && <p className="offer-form-hint" role="status">Loading promo codes…</p>}
            {!offersLoading && savedOffers.length === 0 && (
              <div className="offer-empty-codes">
                <p>No promo codes yet. Save an offer to create its linked code.</p>
                <button type="button" className="offer-secondary-button" onClick={() => setActiveView('offers')}>
                  Create your first offer
                </button>
              </div>
            )}
            {savedOffers.map((offer) => {
              const activeNow = isSavedOfferActive(offer);
              const limitReached = offer.maxRedemptions != null
                && Number(offer.redemptionCount) >= Number(offer.maxRedemptions);
              const message = buildOfferMessage({
                storeName,
                productName: offer.productName,
                offerPrice: offer.offerPrice,
                discountAmount: offer.discountAmount,
                startsOn: offer.startsOn,
                endsOn: offer.endsOn,
                promoCode: offer.code,
              });
              return (
                <article className="offer-saved-item" key={offer.id}>
                  <div className="offer-saved-item-heading">
                    <strong>{offer.productName}</strong>
                    <span className={offer.active && !limitReached ? 'offer-status-active' : 'offer-status-inactive'}>
                      {!offer.active ? 'Deactivated' : limitReached ? 'Limit reached' : activeNow ? 'Active' : 'Scheduled / expired'}
                    </span>
                  </div>
                  <p className="offer-saved-code">{offer.code}</p>
                  <p className="offer-form-hint">
                    Linked offer: {formatCurrency(offer.offerPrice)} · Valid {formatDate(offer.startsOn)}–{formatDate(offer.endsOn)}
                    {' · '}Used {offer.redemptionCount}/{offer.maxRedemptions ?? '∞'}
                  </p>
                  <div className="offer-code-actions">
                    <button type="button" className="offer-secondary-button" onClick={() => copyText(offer.code, 'Promo code copied.')}>
                      Copy code
                    </button>
                    <button
                      type="button"
                      className="offer-secondary-button"
                      onClick={() => openWhatsAppChat('', message)}
                      disabled={!activeNow}
                    >
                      Share
                    </button>
                    <button
                      type="button"
                      className="offer-secondary-button"
                      onClick={() => onApplyOffer?.({ ...offer, promoCode: offer.code })}
                      disabled={!activeNow || !onApplyOffer}
                    >
                      Apply to bill
                    </button>
                    {offer.active && (
                      <button type="button" className="offer-text-button" onClick={() => deactivateOffer(offer)}>
                        Deactivate offer
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {notice && <p className="offer-notice" role="status">{notice}</p>}
      {error && <p className="offer-error" role="alert">{error}</p>}
    </section>
  );
};

export default OfferGeneratorPage;
