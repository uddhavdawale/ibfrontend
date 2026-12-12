import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createFinanceExpense,
  getFinanceExpenses,
  getFinanceOverview,
  getFinanceProducts,
  setFinanceProductCost,
  voidFinanceExpense,
} from './profitGuardService.js';
import {
  getProfitGuardLanguage,
  getProfitGuardTranslations,
  PROFIT_GUARD_LANGUAGES,
  saveProfitGuardLanguage,
} from './profitGuardI18n.js';
import './ProfitGuardPage.css';

const EXPENSE_CATEGORIES = ['TRANSPORT', 'MAINTENANCE', 'ELECTRICITY', 'LABOUR', 'RENT', 'OTHER'];
const PAGE_SIZE = 25;

const dateValue = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const currentMonthStart = () => {
  const today = new Date();
  return dateValue(new Date(today.getFullYear(), today.getMonth(), 1));
};

const todayValue = () => dateValue(new Date());

const shiftDateValue = (value, days) => {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + days);
  return dateValue(date);
};

const money = (value, language) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const locale = language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
};

const dateLabel = (value, language) => {
  if (!value) return '—';
  const locale = language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
  return new Date(`${value}T00:00:00`).toLocaleDateString(locale);
};

const categoryKey = (category) => ({
  TRANSPORT: 'transport',
  MAINTENANCE: 'maintenance',
  ELECTRICITY: 'electricity',
  LABOUR: 'labour',
  RENT: 'rent',
  OTHER: 'otherCategory',
}[category] || 'otherCategory');

const getPageCount = (page) => Math.max(1, Number(page?.totalPages) || 1);

const ProfitGuardPage = ({ canWrite = false }) => {
  const navigate = useNavigate();
  const [language, setLanguage] = useState(getProfitGuardLanguage);
  const t = useMemo(() => getProfitGuardTranslations(language), [language]);
  const [activeTab, setActiveTab] = useState('overview');
  const [from, setFrom] = useState(currentMonthStart);
  const [to, setTo] = useState(todayValue);
  const [includeVoided, setIncludeVoided] = useState(false);
  const [overview, setOverview] = useState(null);
  const [expensePage, setExpensePage] = useState(0);
  const [expenses, setExpenses] = useState({ content: [], totalPages: 0 });
  const [productPage, setProductPage] = useState(0);
  const [products, setProducts] = useState({ content: [], totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [productsLoading, setProductsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingProductId, setEditingProductId] = useState(null);
  const [costDraft, setCostDraft] = useState('');
  const [expenseForm, setExpenseForm] = useState({
    category: 'ELECTRICITY',
    amount: '',
    expenseDate: todayValue(),
    paymentMethod: '',
    note: '',
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    setOverview(null);
    setExpenses({ content: [], totalPages: 0 });
    Promise.all([
      getFinanceOverview(from, to, controller.signal),
      getFinanceExpenses(from, to, expensePage, PAGE_SIZE, includeVoided, controller.signal),
    ])
      .then(([nextOverview, nextExpenses]) => {
        if (!active) return;
        setOverview(nextOverview);
        setExpenses(nextExpenses);
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setError(loadError.message || t.loadError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [from, to, expensePage, includeVoided, refreshKey, t.loadError]);

  useEffect(() => {
    if (activeTab !== 'margins') return undefined;
    const controller = new AbortController();
    let active = true;
    setProductsLoading(true);
    setProducts({ content: [], totalPages: 0 });
    getFinanceProducts(productPage, 50, controller.signal)
      .then((nextProducts) => {
        if (active) setProducts(nextProducts);
      })
      .catch((loadError) => {
        if (!active || loadError.name === 'AbortError') return;
        setError(loadError.message || t.loadError);
      })
      .finally(() => {
        if (active) setProductsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeTab, productPage, refreshKey, t.loadError]);

  const handleLanguageChange = (event) => {
    setLanguage(saveProfitGuardLanguage(event.target.value));
  };

  const refresh = () => {
    setMessage('');
    setRefreshKey((current) => current + 1);
  };

  const handleExpenseChange = (event) => {
    const { name, value } = event.target;
    setExpenseForm((current) => ({ ...current, [name]: value }));
  };

  const handleExpenseSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await createFinanceExpense({
        ...expenseForm,
        amount: Number(expenseForm.amount),
        paymentMethod: expenseForm.paymentMethod || null,
        note: expenseForm.note.trim() || null,
      });
      setExpenseForm((current) => ({ ...current, amount: '', note: '' }));
      setExpensePage(0);
      setMessage(t.saved);
      refresh();
    } catch (saveError) {
      setError(saveError.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleVoidExpense = async (expenseId) => {
    if (!window.confirm(t.confirmVoid)) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await voidFinanceExpense(expenseId);
      setMessage(t.voided);
      refresh();
    } catch (saveError) {
      setError(saveError.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleCostSubmit = async (event, productId) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await setFinanceProductCost(productId, costDraft);
      setEditingProductId(null);
      setCostDraft('');
      setMessage(t.costSaved);
      refresh();
    } catch (saveError) {
      setError(saveError.message || t.saveError);
    } finally {
      setSaving(false);
    }
  };

  const expenseCategories = overview?.expensesByCategory || [];
  const maxCategoryAmount = Math.max(1, ...expenseCategories.map((item) => Number(item.amount) || 0));
  const coverage = Math.max(0, Math.min(100, Number(overview?.costCoveragePercent) || 0));

  return (
    <main className="profit-guard-page">
      <header className="profit-guard-header">
        <button type="button" className="profit-back-button" onClick={() => navigate('/dashboard')}>
          <span aria-hidden="true">←</span> {t.back}
        </button>
        <div className="profit-header-actions">
          <label className="profit-language-picker">
            <span>{t.language}</span>
            <select value={language} onChange={handleLanguageChange} aria-label={t.language}>
              {PROFIT_GUARD_LANGUAGES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button type="button" className="profit-refresh-button" onClick={refresh} disabled={loading || saving} aria-label={t.refresh} title={t.refresh}>
            ↻
          </button>
        </div>
      </header>

      <section className="profit-hero">
        <div className="profit-hero-copy">
          <span className="profit-eyebrow">{t.shopOwnerView}</span>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        <div className="profit-hero-mark" aria-hidden="true">
          <span>₹</span><i /><i /><i />
        </div>
      </section>

      <nav className="profit-tabs" aria-label={t.title}>
        {[
          ['overview', t.overview],
          ['expenses', t.expenses],
          ['margins', t.margins],
        ].map(([value, label]) => (
          <button
            type="button"
            key={value}
            className={activeTab === value ? 'active' : ''}
            aria-current={activeTab === value ? 'page' : undefined}
            onClick={() => setActiveTab(value)}
          >
            {label}
          </button>
        ))}
      </nav>

      <section className="profit-period-filter" aria-label={t.overview}>
        <label>
          <span>{t.from}</span>
          <input
            type="date"
            value={from}
            min={shiftDateValue(to, -366)}
            max={to}
            onChange={(event) => {
              if (!event.target.value) return;
              setFrom(event.target.value);
              setExpensePage(0);
            }}
          />
        </label>
        <label>
          <span>{t.to}</span>
          <input
            type="date"
            value={to}
            min={from}
            max={shiftDateValue(from, 366) < todayValue() ? shiftDateValue(from, 366) : todayValue()}
            onChange={(event) => {
              if (!event.target.value) return;
              setTo(event.target.value);
              setExpensePage(0);
            }}
          />
        </label>
      </section>

      {error && (
        <div className="profit-feedback error" role="alert">
          <span>{error}</span><button type="button" onClick={refresh}>{t.retry}</button>
        </div>
      )}
      {message && <div className="profit-feedback success" role="status">{message}</div>}
      {loading && <div className="profit-loading" role="status">{t.loading}</div>}

      {!loading && activeTab === 'overview' && overview && (
        <>
          <section className="profit-metric-grid" aria-label={t.overview}>
            <article className="profit-metric sales">
              <span>{t.netSales}</span>
              <strong>{money(overview.netSales, language)}</strong>
              <small>{dateLabel(from, language)} – {dateLabel(to, language)}</small>
            </article>
            <article className="profit-metric adjustments">
              <span>{t.revenueAdjustments}</span>
              <strong>{money(overview.revenueAdjustments, language)}</strong>
              <small>{t.salesReturns}: {money(overview.salesReturnsAmount, language)} · {t.exchangeNet}: {money(overview.exchangeNetSales, language)}</small>
            </article>
            <article className="profit-metric cost">
              <span>{t.cogs}</span>
              <strong>{money(overview.costOfGoodsSold, language)}</strong>
              <small>{coverage.toLocaleString(language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN')}% {t.costCoverage.toLowerCase()}</small>
            </article>
            <article className="profit-metric gross">
              <span>{t.grossProfit}</span>
              <strong>{money(overview.grossProfit, language)}</strong>
              <small>{overview.profitStatus === 'COMPLETE' ? t.costComplete : t.costIncomplete}</small>
            </article>
            <article className="profit-metric expenses">
              <span>{t.operatingExpenses}</span>
              <strong>{money(overview.operatingExpenses, language)}</strong>
              <small>{expenseCategories.length} {t.category.toLowerCase()}</small>
            </article>
            <article className={`profit-metric operating ${overview.operatingProfit < 0 ? 'negative' : ''}`}>
              <span>{t.operatingProfit}</span>
              <strong>{money(overview.operatingProfit, language)}</strong>
              <small>{overview.profitStatus === 'COMPLETE' ? t.costComplete : t.costIncomplete}</small>
            </article>
          </section>

          <section className="profit-summary-grid">
            <article className="profit-panel category-panel">
              <div className="profit-panel-heading">
                <div><span className="profit-eyebrow">{t.expenses}</span><h2>{t.operatingExpenses}</h2></div>
                <button type="button" onClick={() => setActiveTab('expenses')}>{t.addExpense} <span aria-hidden="true">→</span></button>
              </div>
              {expenseCategories.length === 0 ? <p className="profit-empty">{t.noExpenses}</p> : (
                <div className="profit-category-list">
                  {expenseCategories.map((item) => (
                    <div className="profit-category-row" key={item.category}>
                      <div><span>{t[categoryKey(item.category)]}</span><strong>{money(item.amount, language)}</strong></div>
                      <div className="profit-category-track"><span style={{ width: `${(Number(item.amount) / maxCategoryAmount) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              )}
            </article>
            <article className="profit-panel coverage-panel">
              <span className="profit-eyebrow">{t.costCoverage}</span>
              <h2>{overview.profitStatus === 'COMPLETE' ? t.costComplete : t.costIncomplete}</h2>
              <div className="profit-coverage-track"><span style={{ width: `${coverage}%` }} /></div>
              <strong>{coverage}%</strong>
              {Number(overview.missingCostLineCount) > 0 && (
                <p>{overview.missingCostLineCount} {t.missingCosts}</p>
              )}
              <small>{t.incompleteHelp}</small>
            </article>
          </section>
          <p className="profit-disclaimer">{t.expenseNote}</p>
        </>
      )}

      {!loading && activeTab === 'expenses' && (
        <section className="profit-expense-layout">
          {canWrite && (
            <form className="profit-panel profit-expense-form" onSubmit={handleExpenseSubmit}>
              <div className="profit-panel-heading">
                <div><span className="profit-eyebrow">{t.dailyRecord}</span><h2>{t.addExpense}</h2></div>
                <span className="profit-form-icon" aria-hidden="true">＋</span>
              </div>
              <label><span>{t.category}</span>
                <select name="category" value={expenseForm.category} onChange={handleExpenseChange} required>
                  {EXPENSE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>{t[categoryKey(category)]}</option>
                  ))}
                </select>
              </label>
              <div className="profit-form-row">
                <label><span>{t.amount}</span><input name="amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={expenseForm.amount} onChange={handleExpenseChange} required /></label>
                <label><span>{t.expenseDate}</span><input name="expenseDate" type="date" max={todayValue()} value={expenseForm.expenseDate} onChange={handleExpenseChange} required /></label>
              </div>
              <label><span>{t.paymentMethod}</span>
                <select name="paymentMethod" value={expenseForm.paymentMethod} onChange={handleExpenseChange}>
                  <option value="">{t.selectPayment}</option>
                  <option value="CASH">{t.cash}</option>
                  <option value="UPI">{t.upi}</option>
                  <option value="CARD">{t.card}</option>
                  <option value="BANK_TRANSFER">{t.bank}</option>
                  <option value="OTHER">{t.other}</option>
                </select>
              </label>
              <label><span>{t.note}</span><input name="note" maxLength="500" value={expenseForm.note} onChange={handleExpenseChange} placeholder={t.optionalNote} /></label>
              <p className="profit-inline-note">{t.transportClassification}</p>
              <button type="submit" className="profit-primary-button" disabled={saving}>
                {saving ? t.saving : t.saveExpense}
              </button>
            </form>
          )}

          <article className="profit-panel profit-expense-history">
            <div className="profit-panel-heading">
              <div>
                <span className="profit-eyebrow">{t.from} {dateLabel(from, language)} — {dateLabel(to, language)}</span>
                <h2>{t.expenseHistory}</h2>
                <label className="profit-void-filter">
                  <input
                    type="checkbox"
                    checked={includeVoided}
                    onChange={(event) => {
                      setIncludeVoided(event.target.checked);
                      setExpensePage(0);
                    }}
                  />
                  <span>{t.showVoided}</span>
                </label>
              </div>
              <strong>{money(overview?.operatingExpenses, language)}</strong>
            </div>
            {expenses.content?.length ? (
              <div className="profit-expense-list">
                {expenses.content.map((expense) => (
                  <article className={`profit-expense-row ${expense.voidedAt ? 'voided' : ''}`} key={expense.id}>
                    <span className="profit-expense-icon" aria-hidden="true">
                      {expense.category === 'ELECTRICITY' ? '⚡' : expense.category === 'TRANSPORT' ? '🚚' : expense.category === 'LABOUR' ? '👥' : '↗'}
                    </span>
                    <div className="profit-expense-copy">
                      <strong>{t[categoryKey(expense.category)]}</strong>
                      <span>
                        {dateLabel(expense.expenseDate, language)}
                        {expense.note ? ` · ${expense.note}` : ''}
                        {expense.voidedAt ? ` · ${t.voidedLabel}` : ''}
                      </span>
                    </div>
                    <strong className="profit-expense-amount">{money(expense.amount, language)}</strong>
                    {canWrite && !expense.voidedAt && <button type="button" className="profit-void-button" onClick={() => handleVoidExpense(expense.id)} disabled={saving}>{t.void}</button>}
                  </article>
                ))}
              </div>
            ) : <p className="profit-empty">{t.noExpenses}</p>}
            <div className="profit-pagination">
              <button type="button" onClick={() => setExpensePage((page) => Math.max(0, page - 1))} disabled={expensePage <= 0 || loading}>{t.previous}</button>
              <span>{t.page} {expensePage + 1} {t.of} {getPageCount(expenses)}</span>
              <button type="button" onClick={() => setExpensePage((page) => page + 1)} disabled={expensePage + 1 >= getPageCount(expenses) || loading}>{t.next}</button>
            </div>
          </article>
        </section>
      )}

      {!loading && activeTab === 'margins' && (
        <section className="profit-panel profit-products-panel">
          <div className="profit-panel-heading">
            <div><span className="profit-eyebrow">{t.products}</span><h2>{t.margins}</h2></div>
            <span className="profit-product-guide">{t.costGuide}</span>
          </div>
          {productsLoading ? <p className="profit-loading" role="status">{t.loading}</p> : products.content?.length ? (
            <div className="profit-table-wrap">
              <table className="profit-products-table">
                <thead><tr>
                  <th>{t.product}</th><th>{t.stock}</th><th>{t.salePrice}</th><th>{t.mrp}</th>
                  <th>{t.averageCost}</th><th>{t.lastCost}</th><th>{t.estimatedMargin}</th><th>{t.costBasis}</th>
                </tr></thead>
                <tbody>
                  {products.content.map((product) => (
                    <tr key={product.id}>
                      <td data-label={t.product}><strong>{product.name}</strong><small>{product.sku || '—'}</small></td>
                      <td data-label={t.stock}>{product.quantity ?? 0} {product.unit || ''}</td>
                      <td data-label={t.salePrice}>{money(product.salePrice, language)}</td>
                      <td data-label={t.mrp}>{money(product.mrp, language)}</td>
                      <td data-label={t.averageCost}>{money(product.averageCost, language)}</td>
                      <td data-label={t.lastCost}>{money(product.lastPurchaseCost, language)}</td>
                      <td data-label={t.estimatedMargin} className={Number(product.estimatedUnitMargin) < 0 ? 'margin-negative' : ''}>
                        {money(product.estimatedUnitMargin, language)}
                        {product.estimatedMarginPercent !== null && <small>{product.estimatedMarginPercent}%</small>}
                        {Number(product.estimatedUnitMargin) < 0 && <em>{t.marginWarning}</em>}
                        {Number(product.salePrice) > Number(product.mrp) && <em>{t.belowMrp}</em>}
                      </td>
                      <td data-label={t.costBasis}>
                        {editingProductId === product.id ? (
                          <form className="profit-cost-edit" onSubmit={(event) => handleCostSubmit(event, product.id)}>
                            <input aria-label={t.averageCost} type="number" min="0" step="0.0001" value={costDraft} onChange={(event) => setCostDraft(event.target.value)} required />
                            <button type="submit" disabled={saving}>{t.saveCost}</button>
                            <button type="button" onClick={() => setEditingProductId(null)}>{t.cancel}</button>
                          </form>
                        ) : (
                          <span className={`profit-cost-basis ${product.costBasis === 'NOT_SET' ? 'unset' : ''}`}>
                            {product.costBasis === 'AVERAGE' ? t.averageBasis
                              : product.costBasis === 'LAST_PURCHASE' ? t.lastBasis
                                : product.costBasis === 'MANUAL' ? t.manualBasis : t.noCost}
                            {canWrite && <button type="button" onClick={() => { setEditingProductId(product.id); setCostDraft(String(product.averageCost ?? product.lastPurchaseCost ?? '')); }}>{product.costBasis === 'NOT_SET' ? t.setCost : t.editCost}</button>}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="profit-empty">{t.noProducts}</p>}
          <div className="profit-pagination">
            <button type="button" onClick={() => setProductPage((page) => Math.max(0, page - 1))} disabled={productPage <= 0 || productsLoading}>{t.previous}</button>
            <span>{t.page} {productPage + 1} {t.of} {getPageCount(products)}</span>
            <button type="button" onClick={() => setProductPage((page) => page + 1)} disabled={productPage + 1 >= getPageCount(products) || productsLoading}>{t.next}</button>
          </div>
        </section>
      )}
    </main>
  );
};

export default ProfitGuardPage;
