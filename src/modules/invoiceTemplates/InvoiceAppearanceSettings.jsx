import React, { useEffect, useState } from 'react';
import {
  DEFAULT_INVOICE_APPEARANCE,
  getInvoiceAccentTextColor,
  INVOICE_TEMPLATE_CHOICES,
  readInvoiceAppearance,
  saveInvoiceAppearance,
} from './invoiceTemplatePreferences';
import './InvoiceAppearanceSettings.css';

const InvoiceAppearanceSettings = () => {
  const [appearance, setAppearance] = useState(DEFAULT_INVOICE_APPEARANCE);
  const [savedAppearance, setSavedAppearance] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    try {
      const saved = readInvoiceAppearance();
      setAppearance(saved);
      setSavedAppearance(saved);
    } catch (loadError) {
      setError(loadError.message || 'Unable to load invoice appearance settings.');
    }
  }, []);

  const updateAppearance = (changes) => {
    setAppearance((current) => ({ ...current, ...changes }));
    setError('');
    setMessage('');
  };

  const save = () => {
    setError('');
    setMessage('');
    try {
      const saved = saveInvoiceAppearance(appearance);
      setAppearance(saved);
      setSavedAppearance(saved);
      setMessage('Invoice appearance saved for this account on this browser.');
    } catch (saveError) {
      setError(saveError.message || 'Unable to save invoice appearance settings.');
    }
  };

  const restoreDefault = () => {
    setAppearance({ ...DEFAULT_INVOICE_APPEARANCE });
    setError('');
    setMessage('');
  };

  return (
    <section className="profile-card invoice-appearance-settings" aria-labelledby="invoice-appearance-title">
      <div className="invoice-appearance-heading">
        <div>
          <h2 id="invoice-appearance-title">Invoice appearance</h2>
          <p>Choose the layout and accent color used when invoice previews and PDFs are created.</p>
        </div>
        <span className="invoice-appearance-local-badge">This browser</span>
      </div>

      {error && <div className="profile-feedback profile-feedback-error" role="alert">{error}</div>}
      {message && <div className="profile-feedback profile-feedback-success" role="status">{message}</div>}

      <fieldset className="invoice-template-fieldset">
        <legend>Choose a template</legend>
        <div className="invoice-template-options">
          {INVOICE_TEMPLATE_CHOICES.map((template) => (
            <button
              type="button"
              key={template.id}
              className={`invoice-template-choice ${appearance.templateId === template.id ? 'selected' : ''}`}
              aria-pressed={appearance.templateId === template.id}
              onClick={() => updateAppearance({ templateId: template.id })}
            >
              <span
                className={`invoice-template-mini template-${template.id}`}
                style={{
                  '--invoice-accent': appearance.accentColor,
                  '--invoice-accent-text': getInvoiceAccentTextColor(appearance.accentColor),
                }}
              >
                <span className="invoice-template-mini-header">
                  <span className="invoice-template-mini-name">YOUR STORE</span>
                  <span className="invoice-template-mini-title">INVOICE</span>
                </span>
                <span className="invoice-template-mini-details" />
                <span className="invoice-template-mini-table">
                  <span /><span /><span />
                </span>
                <span className="invoice-template-mini-total" />
              </span>
              <span className="invoice-template-choice-copy">
                <strong>{template.name}</strong>
                <span>{template.description}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="invoice-accent-control">
        <div>
          <label htmlFor="invoice-accent-color">Invoice accent color</label>
          <p>Used for key headings, table accents, and template details.</p>
        </div>
        <div className="invoice-accent-input-wrap">
          <input
            id="invoice-accent-color"
            type="color"
            value={appearance.accentColor}
            onChange={(event) => updateAppearance({ accentColor: event.target.value })}
          />
          <output htmlFor="invoice-accent-color">{appearance.accentColor.toUpperCase()}</output>
        </div>
      </div>

      <div className="invoice-appearance-footer">
        <p>Preferences are saved in this browser and do not change invoice totals or tax calculations.</p>
        <div>
          <button type="button" className="invoice-appearance-reset" onClick={restoreDefault}>
            Restore classic
          </button>
          <button
            type="button"
            className="invoice-appearance-save"
            onClick={save}
            disabled={savedAppearance !== null
              && appearance.templateId === savedAppearance.templateId
              && appearance.accentColor === savedAppearance.accentColor}
          >
            Save appearance
          </button>
        </div>
      </div>
    </section>
  );
};

export default InvoiceAppearanceSettings;
