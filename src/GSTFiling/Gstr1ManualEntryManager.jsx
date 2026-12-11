import React, { useMemo, useState } from 'react';
import { API_ENDPOINTS, apiFetch } from '../Config/api';
import { GSTR1_MANUAL_TEMPLATES } from './gstr1WorkingPaper';

const selectOptions = {
  Portal_Table: ['4A', '4B', '4C', '6B', '6C'],
  Reverse_Charge: ['Yes', 'No'],
  Deemed_Export: ['Yes', 'No'],
  Differential_Rate_Eligibility: ['Yes', 'No'],
  SEZ_Supply_Type: ['None', 'With payment', 'Without payment'],
  SEZ_Payment_Status: ['With payment', 'Without payment'],
  GST_Payment_Option: ['With payment', 'Without payment'],
  Supply_Type: ['INTRA', 'INTER'],
  Note_Type: ['Credit', 'Debit', 'Refund Voucher'],
  Supply_Category: ['B2B', 'B2C', 'URP2B', 'URP2C'],
  Liability_Type_TCS_or_9_5: ['TCS', '9(5)'],
};

const numericField = (field) => (
  field.includes('Value')
  || field.includes('Difference')
  || field.includes('Advance')
  || field.includes('Supplies')
  || ['Tax_Rate', 'CGST', 'SGST', 'IGST', 'Cess', 'Quantity', 'Total_Documents', 'Cancelled_Documents', 'Net_Issued_Documents'].includes(field)
);

const labelFor = (field) => field.replace(/_/g, ' ');
const emptyValues = (template) => Object.fromEntries(template.columns.map((field) => [field, '']));
const hasValues = (values) => Object.values(values).some((value) => String(value || '').trim());

const readErrorMessage = async (response, fallback) => {
  try {
    const body = await response.json();
    return body.message || body.detail || fallback;
  } catch {
    return fallback;
  }
};

const Gstr1ManualEntryManager = ({ period, entries, loading, onSaved, onDeleted }) => {
  const [selectedSection, setSelectedSection] = useState(GSTR1_MANUAL_TEMPLATES[0].key);
  const [values, setValues] = useState(() => emptyValues(GSTR1_MANUAL_TEMPLATES[0]));
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState('');
  const template = GSTR1_MANUAL_TEMPLATES.find((section) => section.key === selectedSection);
  const sectionEntries = useMemo(
    () => entries.filter((entry) => entry.section === selectedSection),
    [entries, selectedSection],
  );

  const updateField = (field, value) => {
    setValues((current) => ({ ...current, [field]: value }));
  };

  const resetForm = (nextTemplate = template) => {
    setEditingId(null);
    setValues(emptyValues(nextTemplate));
    setError('');
  };

  const changeSection = (nextSection) => {
    const nextTemplate = GSTR1_MANUAL_TEMPLATES.find((section) => section.key === nextSection);
    if (!nextTemplate) return;
    if ((editingId || hasValues(values))
      && !window.confirm('Discard the unsaved changes and switch GSTR-1 sections?')) {
      return;
    }
    setSelectedSection(nextSection);
    resetForm(nextTemplate);
  };

  const editEntry = (entry) => {
    const nextTemplate = GSTR1_MANUAL_TEMPLATES.find((section) => section.key === entry.section);
    if (!nextTemplate) return;
    setSelectedSection(entry.section);
    setEditingId(entry.id);
    setValues({ ...emptyValues(nextTemplate), ...entry.values });
    setError('');
  };

  const submitEntry = async (event) => {
    event.preventDefault();
    if (!template || saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await apiFetch(
        editingId
          ? API_ENDPOINTS.gstr1ManualEntryById(editingId)
          : API_ENDPOINTS.gstr1ManualEntries,
        {
          method: editingId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ period, section: selectedSection, values }),
        },
      );
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, `Could not save this section (${response.status}).`));
      }
      const savedEntry = await response.json();
      onSaved(savedEntry);
      resetForm();
    } catch (saveError) {
      setError(saveError.message || 'Could not save this GSTR-1 entry. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const deleteEntry = async (entry) => {
    if (deletingId || !window.confirm('Delete this saved GSTR-1 entry? This cannot be undone.')) return;
    setDeletingId(entry.id);
    setError('');
    try {
      const response = await apiFetch(API_ENDPOINTS.gstr1ManualEntryById(entry.id), { method: 'DELETE' });
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, `Could not delete this entry (${response.status}).`));
      }
      onDeleted(entry.id);
      if (editingId === entry.id) resetForm();
    } catch (deleteError) {
      setError(deleteError.message || 'Could not delete this GSTR-1 entry. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const fieldIsRequired = (field) => (
    template.requiredFields.includes(field)
    || (template.key === 'section_9_5'
      && field === 'Recipient_GSTIN'
      && ['B2B', 'URP2B'].includes(values.Supply_Category))
  );

  return (
    <section className="gstr1-data-panel gstr1-entry-manager">
      <div className="gstr1-section-heading">
        <div>
          <h2>Capture additional return details</h2>
          <p>Saved to this store and return period, and included in the working paper.</p>
        </div>
      </div>

      <div className="gstr1-entry-layout">
        <form className="gstr1-entry-form" onSubmit={submitEntry}>
          <label className="gstr1-entry-section-picker">
            <span>GSTR-1 section</span>
            <select value={selectedSection} onChange={(event) => changeSection(event.target.value)} disabled={saving}>
              {GSTR1_MANUAL_TEMPLATES.map((section) => (
                <option key={section.key} value={section.key}>{section.section}</option>
              ))}
            </select>
          </label>

          <div className="gstr1-entry-fields">
            {template.columns.map((field) => {
              const options = selectOptions[field];
              const inputType = field.endsWith('_Date') ? 'date' : numericField(field) ? 'number' : 'text';
              const required = fieldIsRequired(field);
              const commonProps = {
                id: `gstr1-${selectedSection}-${field}`,
                name: field,
                value: values[field] || '',
                required,
                disabled: saving,
                onChange: (event) => updateField(field, event.target.value),
              };

              return (
                <label key={field} className={field === 'Notes' || field === 'Supply_Flags_To_Confirm' ? 'gstr1-entry-field gstr1-entry-field--wide' : 'gstr1-entry-field'}>
                  <span>{labelFor(field)}{required ? ' *' : ''}</span>
                  {options ? (
                    <select {...commonProps}>
                      <option value="">Select…</option>
                      {options.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : field === 'Notes' || field === 'Supply_Flags_To_Confirm' ? (
                    <textarea {...commonProps} rows="2" maxLength="2000" />
                  ) : (
                    <input
                      {...commonProps}
                      type={inputType}
                      step={inputType === 'number' ? 'any' : undefined}
                      maxLength={inputType === 'text' ? 2000 : undefined}
                      placeholder={field === 'Place_of_Supply' ? 'GST state code, e.g. 27' : ''}
                    />
                  )}
                </label>
              );
            })}
          </div>

          {error && <p className="gstr1-entry-error" role="alert">{error}</p>}

          <div className="gstr1-entry-actions">
            <button type="submit" className="gstr1-button gstr1-button--primary" disabled={saving || loading}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add entry'}
            </button>
            {editingId && (
              <button type="button" className="gstr1-button gstr1-button--secondary" onClick={() => resetForm()} disabled={saving}>
                Cancel edit
              </button>
            )}
          </div>
          <p className="gstr1-review-note">Enter one row per applicable rate/document combination. Confirm all figures and classifications against source records and the GST Portal.</p>
        </form>

        <div className="gstr1-entry-saved">
          <div className="gstr1-entry-saved-heading">
            <h3>Saved for {period}</h3>
            <span>{loading ? 'Loading…' : `${sectionEntries.length} entr${sectionEntries.length === 1 ? 'y' : 'ies'}`}</span>
          </div>
          {sectionEntries.length ? (
            <div className="gstr1-entry-list">
              {sectionEntries.map((entry) => (
                <article className="gstr1-entry-card" key={entry.id}>
                  <div className="gstr1-entry-card-heading">
                    <strong>Entry #{entry.id}</strong>
                    <div className="gstr1-entry-actions">
                      <button type="button" className="gstr1-button gstr1-button--secondary" onClick={() => editEntry(entry)} disabled={saving || deletingId !== null}>
                        Edit
                      </button>
                      <button type="button" className="gstr1-button gstr1-button--danger" onClick={() => deleteEntry(entry)} disabled={deletingId !== null}>
                        {deletingId === entry.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  </div>
                  <dl>
                    {template.columns.filter((field) => entry.values?.[field]).map((field) => (
                      <div key={field}>
                        <dt>{labelFor(field)}</dt>
                        <dd>{entry.values[field]}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          ) : (
            <p className="gstr1-entry-empty">{loading ? 'Loading saved entries…' : 'No entries saved in this section for this period.'}</p>
          )}
        </div>
      </div>
    </section>
  );
};

export default Gstr1ManualEntryManager;
