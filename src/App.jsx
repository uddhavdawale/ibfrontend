import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './App.css';
import { APP_CONFIG } from './Config/appConfig';
import ProductTour from './modules/marketing/ProductTour';

const themeOptions = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'aurora', label: 'Aurora' }
];

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('ib-theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ib-theme', theme);
  }, [theme]);

  return (
    <div className={`app-landing theme-${theme}`}>
      <div className="landing-glow landing-glow-one" />
      <div className="landing-glow landing-glow-two" />

      <header className="landing-header">
        <nav className="landing-nav">
          <Link to="/" className="brand-mark brand-home" aria-label={`${APP_CONFIG.appName} home`}>
            <span className="logo-icon">📦</span>
            <div>
              <strong>{APP_CONFIG.appName}</strong>
              <small>{APP_CONFIG.appTagline}</small>
            </div>
          </Link>
          <div className="nav-actions">
            <span className="nav-pill">Made for Indian retail</span>
            <span className="nav-pill muted">AI development in progress</span>
            <Link to="/" className="nav-home" aria-current="page">Home</Link>
            <Link to="/contact" className="nav-contact">Contact us</Link>
            <div className="theme-switcher" aria-label="Theme selector">
              {themeOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={theme === option.value ? 'theme-option active' : 'theme-option'}
                  onClick={() => setTheme(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Link to="/login" className="nav-login">Login</Link>
          </div>
        </nav>
      </header>

      <main className="landing-main">
        <section className="hero-copy">
          <div className="eyebrow">Made for Indian retailers and the teams behind them</div>
          <h1>Your shop, in sync—from stock to sale.</h1>
          <p>
            Bring products, GST and non-GST billing, customer balances, and sales insights together in one retail workspace. See what needs attention, understand what is selling, and get back to serving your customers.
          </p>

          <div className="hero-actions">
            <Link to="/signup" className="cta-button primary">Get started</Link>
            <a href="#feature-overview-title" className="cta-button secondary">Explore the features</a>
          </div>

          <div className="proof-row">
            <div>
              <strong>01</strong>
              <span>Stay on top of stock</span>
            </div>
            <div>
              <strong>02</strong>
              <span>Bill with confidence</span>
            </div>
            <div>
              <strong>03</strong>
              <span>See what is selling</span>
            </div>
          </div>
        </section>

        <section className="hero-panel">
          <div className="panel-card primary-card">
            <div className="card-topline">
              <span className="status-dot" />
              Your retail workspace
            </div>
            <div className="metric-stack">
              <div>
                <label>Products & stock</label>
                <strong>Know what needs restocking</strong>
              </div>
              <div>
                <label>Sales & invoices</label>
                <strong>See what is selling</strong>
              </div>
            </div>
            <div className="mini-chart">
              <span style={{ height: '35%' }} />
              <span style={{ height: '56%' }} />
              <span style={{ height: '48%' }} />
              <span style={{ height: '76%' }} />
              <span style={{ height: '62%' }} />
              <span style={{ height: '92%' }} />
            </div>
          </div>

          <div className="panel-card lower-card">
            <div className="card-list-item">
              <span className="icon-badge purple">📦</span>
              <div>
                <strong>Inventory health</strong>
                <small>See which items are running low</small>
              </div>
            </div>
            <div className="card-list-item">
              <span className="icon-badge blue">💰</span>
              <div>
                <strong>Billing flow</strong>
                <small>Create GST and non-GST bills</small>
              </div>
            </div>
            <div className="card-list-item">
              <span className="icon-badge green">📋</span>
              <div>
                <strong>Customer balances</strong>
                <small>Keep payments and dues in view</small>
              </div>
            </div>
          </div>
        </section>
      </main>

      <section className="ai-buddy-preview" aria-labelledby="ai-buddy-title">
        <div className="ai-buddy-icon" aria-hidden="true">✦</div>
        <div className="ai-buddy-copy">
          <span className="feature-overview-kicker">AI development in progress</span>
          <h2 id="ai-buddy-title">Your retail AI Buddy is taking shape</h2>
          <p>
            We are developing a retail companion to help you understand sales and stock signals and decide what to review next.
            AI features are not enabled in the app yet.
          </p>
        </div>
        <span className="ai-buddy-status">In development</span>
      </section>

      <section className="how-it-works" aria-labelledby="how-it-works-title">
        <div className="feature-overview-heading">
          <span className="feature-overview-kicker">A clearer way through the work</span>
          <h2 id="how-it-works-title">See your retail day, step by step</h2>
          <p>Illustrative screen previews show how the key information is organized. Your workspace displays your own shop data after sign-in.</p>
        </div>
        <div className="workflow-grid">
          <article className="workflow-card">
            <div className="workflow-illustration inventory-preview" aria-hidden="true">
              <div className="workflow-window">
                <div className="workflow-window-heading">
                  <strong>Inventory</strong>
                  <span className="workflow-chip">Search & filter</span>
                </div>
                <div className="workflow-table-heading"><span>PRODUCT</span><span>STOCK STATUS</span></div>
                <div className="workflow-table-row"><span>Everyday item</span><span className="workflow-status in-stock">In stock</span></div>
                <div className="workflow-table-row"><span>Popular item</span><span className="workflow-status low-stock">Low stock</span></div>
              </div>
            </div>
            <span className="workflow-step">01</span>
            <h3>Know what is on hand</h3>
            <p>Search products and use stock status to see what may need your attention.</p>
          </article>
          <article className="workflow-card">
            <div className="workflow-illustration billing-preview" aria-hidden="true">
              <div className="workflow-window">
                <div className="workflow-window-heading">
                  <strong>New invoice</strong>
                  <span className="workflow-chip">GST / non-GST</span>
                </div>
                <div className="workflow-invoice-row"><span>Customer</span><span>Selected</span></div>
                <div className="workflow-invoice-row"><span>Items</span><span>Added to bill</span></div>
                <div className="workflow-total"><span>Invoice total</span><strong>From bill items</strong></div>
              </div>
            </div>
            <span className="workflow-step">02</span>
            <h3>Bill with confidence</h3>
            <p>Create GST or non-GST invoices and keep customer and item details together.</p>
          </article>
          <article className="workflow-card">
            <div className="workflow-illustration insight-preview" aria-hidden="true">
              <div className="workflow-window">
                <div className="workflow-window-heading">
                  <strong>Product insights</strong>
                  <span className="workflow-chip">Sales view</span>
                </div>
                <div className="workflow-insight-row"><span>Top seller</span><span className="workflow-bar top-bar" /></div>
                <div className="workflow-insight-row"><span>Steady seller</span><span className="workflow-bar middle-bar" /></div>
                <div className="workflow-insight-row"><span>Needs attention</span><span className="workflow-bar short-bar" /></div>
              </div>
            </div>
            <span className="workflow-step">03</span>
            <h3>See what is selling</h3>
            <p>Compare product performance and spot items that may need a closer look.</p>
          </article>
        </div>
        <p className="workflow-note">Clear labels help reduce guesswork. Inventory uploads include a preview so you can review the file before importing.</p>
      </section>

      <ProductTour />

      <section className="feature-overview" aria-labelledby="feature-overview-title">
        <div className="feature-overview-heading">
          <span className="feature-overview-kicker">From stock to sale, all in one place</span>
          <h2 id="feature-overview-title">The tools to run your retail day</h2>
          <p>Track products, customers, invoices, and performance in a workspace built around everyday shop operations.</p>
        </div>
        <div className="feature-band">
          <article className="feature-card">
            <span aria-hidden="true">📦</span>
            <h3>Product & inventory control</h3>
            <p>Keep product details, quantities, categories, and low-stock levels organized.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">🧾</span>
            <h3>GST & non-GST billing</h3>
            <p>Create customer invoices and keep bill details ready for your business records.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">📒</span>
            <h3>Sales ledger</h3>
            <p>Review invoices with date, bill-type, and payment-status filters, plus totals for the matching records.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">👥</span>
            <h3>Customer ledger</h3>
            <p>Find customer invoices and follow payments, balances, and account history.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">📋</span>
            <h3>Inventory ledger</h3>
            <p>Search products by name, SKU, category, or HSN/SAC and filter by stock status.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">📈</span>
            <h3>Product insights</h3>
            <p>Compare top and lowest sellers by units and revenue; see profit estimates when cost data is available.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">💳</span>
            <h3>Payments & dues</h3>
            <p>Review payment status and outstanding amounts to stay on top of collections.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">📊</span>
            <h3>Business dashboard</h3>
            <p>Review sales activity, pending payments, and stock health from one overview.</p>
          </article>
        </div>
      </section>

      <section className="feature-overview connected-overview" aria-labelledby="connected-overview-title">
        <div className="feature-overview-heading">
          <span className="feature-overview-kicker">Connected shop workflows</span>
          <h2 id="connected-overview-title">Useful tools, with your shop in control</h2>
          <p>Work with familiar channels, bring in product data, and give staff access that matches their role.</p>
        </div>
        <div className="feature-band">
          <article className="feature-card">
            <span aria-hidden="true">💬</span>
            <h3>WhatsApp Business</h3>
            <p>Connect your shop’s WhatsApp Cloud API to receive and reply to messages, share invoices, and prepare payment reminders.</p>
            <small className="feature-availability">Available integration</small>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">📥</span>
            <h3>Bulk inventory import</h3>
            <p>Upload CSV or Excel inventory sheets, preview rows, and review the data before importing.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">▦</span>
            <h3>Barcode-assisted lookup</h3>
            <p>Find products using supported barcode, GTIN, UPC/EAN, or SKU values during retail workflows.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">↩</span>
            <h3>Payments, returns & exchanges</h3>
            <p>Keep payment activity and customer balances visible, with supported return and exchange workflows.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">🔐</span>
            <h3>Multi-user team access</h3>
            <p>Add staff accounts and assign roles for store management, billing, sales, inventory, and audit work.</p>
          </article>
          <article className="feature-card">
            <span aria-hidden="true">🏬</span>
            <h3>Multi-tenant, multi-store structure</h3>
            <p>Support multiple organizations and stores, with shop data kept within the authorized account context.</p>
          </article>
        </div>
        <p className="integration-availability-note">
          WhatsApp Cloud API is the currently available external platform integration. Other accounting and commerce connectors are not available yet.
        </p>
      </section>

      <section className="landing-bottom-cta" aria-labelledby="landing-bottom-cta-title">
        <div>
          <h2 id="landing-bottom-cta-title">Bring your shop operations together.</h2>
          <p>Sign in to your workspace or set up an account to get started.</p>
        </div>
        <div className="hero-actions">
          <Link to="/signup" className="cta-button primary">Get started</Link>
          <Link to="/login" className="cta-button secondary">Login</Link>
        </div>
      </section>

      <footer className="landing-footer">
        <p>© {APP_CONFIG.footerYear} {APP_CONFIG.appName}. Tools for Indian retailers and their accounting partners.</p>
      </footer>
    </div>
  );
}

export default App;