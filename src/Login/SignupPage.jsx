import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import '../Contact/ContactPage.css';
import './SignupPage.css';
import { API_ENDPOINTS } from '../Config/api';
import { APP_CONFIG } from '../Config/appConfig';
import { encryptSensitiveJsonBody, handleSensitiveFieldsFailure } from '../utils/sensitiveFieldEncryption.js';

const themeOptions = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'aurora', label: 'Aurora' }
];

const MIN_PASSWORD_LENGTH = 12;

const SignupWorkspaceIllustration = () => (
  <div
    className="signup-illustration"
    role="img"
    aria-label="Illustration of a shop owner with product shelves and a simple inventory screen"
  >
    <svg viewBox="0 0 640 360" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="signup-shop-counter" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#60a5fa" />
        </linearGradient>
      </defs>
      <rect x="10" y="10" width="620" height="340" rx="28" fill="#eaf4fb" />
      <circle cx="535" cy="96" r="115" fill="#d5f1ed" />
      <circle cx="102" cy="293" r="75" fill="#dce8ff" />

      <rect x="44" y="53" width="152" height="177" rx="16" fill="#ffffff" stroke="#d4e2ed" strokeWidth="3" />
      <rect x="64" y="78" width="112" height="7" rx="3.5" fill="#d9e7f0" />
      <rect x="64" y="127" width="112" height="7" rx="3.5" fill="#d9e7f0" />
      <rect x="64" y="177" width="112" height="7" rx="3.5" fill="#d9e7f0" />
      <rect x="68" y="91" width="27" height="29" rx="6" fill="#f3bd64" />
      <rect x="101" y="94" width="29" height="26" rx="6" fill="#91d8c8" />
      <rect x="138" y="89" width="25" height="31" rx="6" fill="#f49a83" />
      <rect x="70" y="140" width="30" height="29" rx="6" fill="#8eb8ef" />
      <rect x="107" y="143" width="26" height="26" rx="6" fill="#f4d27b" />
      <rect x="139" y="138" width="25" height="31" rx="6" fill="#b9a2e8" />
      <rect x="72" y="190" width="25" height="27" rx="6" fill="#f49a83" />
      <rect x="103" y="191" width="31" height="26" rx="6" fill="#91d8c8" />
      <rect x="141" y="189" width="25" height="28" rx="6" fill="#f3bd64" />

      <rect x="463" y="55" width="132" height="174" rx="17" fill="#ffffff" stroke="#d4e2ed" strokeWidth="3" />
      <rect x="482" y="76" width="62" height="8" rx="4" fill="#647b96" />
      <rect x="482" y="96" width="92" height="5" rx="2.5" fill="#d9e7f0" />
      <rect x="482" y="120" width="32" height="31" rx="8" fill="#e2f6f1" />
      <path d="M491 136l6 6 12-14" fill="none" stroke="#169b7b" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" />
      <rect x="522" y="123" width="47" height="6" rx="3" fill="#b9c9d8" />
      <rect x="522" y="136" width="36" height="5" rx="2.5" fill="#d9e7f0" />
      <rect x="482" y="163" width="32" height="31" rx="8" fill="#fff4dd" />
      <path d="M491 179h13" fill="none" stroke="#d39120" strokeLinecap="round" strokeWidth="4" />
      <rect x="522" y="166" width="47" height="6" rx="3" fill="#b9c9d8" />
      <rect x="522" y="179" width="36" height="5" rx="2.5" fill="#d9e7f0" />

      <path d="M273 170c11-15 31-23 55-23s45 8 57 23l24 83H249z" fill="#347f92" />
      <path d="M296 103c0-23 14-40 34-40 22 0 37 17 37 40v24c0 23-16 40-37 40s-34-17-34-40z" fill="#f3c6a7" />
      <path d="M294 112c-6-29 5-51 26-57 21-7 44 2 52 21 4 9 4 19 1 30-7-8-12-17-14-26-13 13-34 20-65 19z" fill="#31445e" />
      <circle cx="317" cy="117" r="3" fill="#31445e" />
      <circle cx="344" cy="117" r="3" fill="#31445e" />
      <path d="M320 135c7 7 15 7 22 0" fill="none" stroke="#bd6f65" strokeLinecap="round" strokeWidth="3" />
      <path d="M286 177c-14 7-25 20-30 37l30 19 24-37z" fill="#f3c6a7" />
      <path d="M373 177c15 8 25 21 29 38l-30 18-23-37z" fill="#f3c6a7" />
      <path d="M302 165h55l-8 43-20 14-20-14z" fill="#f6fbff" />

      <rect x="223" y="226" width="254" height="75" rx="17" fill="url(#signup-shop-counter)" />
      <rect x="240" y="239" width="220" height="49" rx="11" fill="#ffffff" opacity=".92" />
      <rect x="260" y="251" width="78" height="6" rx="3" fill="#b9c9d8" />
      <rect x="260" y="264" width="55" height="5" rx="2.5" fill="#d9e7f0" />
      <rect x="385" y="247" width="48" height="31" rx="6" fill="#223b57" />
      <rect x="390" y="252" width="38" height="20" rx="3" fill="#d8f4ee" />
      <path d="M380 281h58l-5 5h-48z" fill="#637b94" />
    </svg>
    <span className="signup-illustration-label">A friendly workspace for your shop</span>
    <span className="signup-illustration-caption">Illustrative preview · your shop data appears after sign-in</span>
  </div>
);

const SignupPage = () => {
  const [theme, setTheme] = useState(() => localStorage.getItem('ib-theme') || 'light');
  
  const [role, setRole] = useState('retailer');
  const [formData, setFormData] = useState({
    // Common fields
    businessName: '', ownerName: '', username: '', email: '', phone: '', dateOfBirth: '', password: '',
    confirmPassword: '', address: '', city: '', pincode: '',
    
    // Retailer fields
    gstin: '', shopType: '',
    
    // Partner/CA fields
    caCertificate: '', pan: '', practiceArea: ''
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  const isPasswordLengthValid = formData.password.length >= MIN_PASSWORD_LENGTH;
  const isPasswordMatch = formData.password.length > 0 && formData.password === formData.confirmPassword;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ib-theme', theme);
  }, [theme]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    const normalizedValue = name === 'gstin' || name === 'pan' ? value.toUpperCase() : value;
    setFormData((previous) => ({ ...previous, [name]: normalizedValue }));
    setError('');
    setSuccessMessage('');
    setFieldErrors((previous) => ({ ...previous, [name]: '' }));
  };

  const mapSignupErrorToFields = (message = '') => {
    const normalized = String(message || '').toLowerCase();
    const nextFieldErrors = { username: '', email: '', password: '', confirmPassword: '' };

    if (normalized.includes('username')) {
      nextFieldErrors.username = message || 'Username is already taken';
    }

    if (normalized.includes('password')) {
      if (normalized.includes('match') || normalized.includes('confirm')) {
        nextFieldErrors.confirmPassword = message || 'Passwords do not match';
      } else {
        nextFieldErrors.password = message || 'Please check your password';
      }
    }

    if (normalized.includes('email already exists') || normalized.includes('email')) {
      nextFieldErrors.email = message || 'Email already exists';
    }

    return nextFieldErrors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const normalizedUsername = formData.username.trim();
    if (!normalizedUsername) {
      setFieldErrors({
        username: 'Username is required',
        email: '',
        password: '',
        confirmPassword: ''
      });
      setError('Username is required');
      return;
    }
    
    if (formData.password !== formData.confirmPassword) {
      setFieldErrors({
        username: '',
        email: '',
        password: '',
        confirmPassword: 'Passwords do not match'
      });
      setError('Passwords do not match');
      return;
    }
    
    if (!isPasswordLengthValid) {
      setFieldErrors({
        username: '',
        email: '',
        password: 'Password must be at least 12 characters long',
        confirmPassword: ''
      });
      setError('Password must be at least 12 characters long');
      return;
    }

    setError('');
    setSuccessMessage('');
    setLoading(true);
    setFieldErrors({ username: '', email: '', password: '', confirmPassword: '' });
    try {
      const signupFields = {
        ...formData,
        businessName: formData.businessName.trim(),
        ownerName: formData.ownerName.trim(),
        username: normalizedUsername,
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        dateOfBirth: isRetailer && formData.dateOfBirth ? formData.dateOfBirth : undefined,
        address: formData.address.trim(),
        city: formData.city.trim(),
        pincode: formData.pincode.trim(),
        gstin: isRetailer && formData.gstin.trim() ? formData.gstin.trim().toUpperCase() : undefined,
        shopType: isRetailer ? formData.shopType : '',
        storeType: isRetailer
          ? formData.shopType === 'pharma'
            ? 'PHARMACY'
            : formData.shopType === 'medical' ? 'MEDICAL' : undefined
          : undefined,
        pan: isPartner && formData.pan.trim() ? formData.pan.trim().toUpperCase() : undefined,
        caCertificate: isPartner ? formData.caCertificate.trim() : '',
        practiceArea: isPartner ? formData.practiceArea : '',
      };
      delete signupFields.confirmPassword;
      delete signupFields.password;
      const payload = {
        role,
        ...signupFields,
        // Backend expects this field name and now performs secure hashing server-side.
        passwordHash: formData.password,
      };

      const encryptedRequest = await encryptSensitiveJsonBody(
        JSON.stringify(payload),
        API_ENDPOINTS.sensitiveFieldsPublicKey,
      );
      const headers = { 'Content-Type': 'application/json' };
      if (encryptedRequest.encrypted) headers['X-Encrypted-Fields'] = 'true';
      const rawResponse = await fetch(API_ENDPOINTS.signup, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: encryptedRequest.body,
      });
      const response = encryptedRequest.encrypted
        ? await handleSensitiveFieldsFailure(rawResponse, API_ENDPOINTS.sensitiveFieldsPublicKey)
        : rawResponse;

      const responseText = await response.text();
      let data = {};
      try {
        const parsedResponse = responseText ? JSON.parse(responseText) : {};
        data = parsedResponse && typeof parsedResponse === 'object' ? parsedResponse : {};
      } catch {
        data = { message: response.ok ? '' : 'The registration service returned an unexpected response.' };
      }
      
      if (response.ok && data.success !== false) {
        const responseMessage = typeof data.message === 'string' ? data.message.trim() : '';
        setSuccessMessage(responseMessage || 'Your registration request has been received.');
        setFormData((current) => ({
          ...current,
          phone: '',
          dateOfBirth: '',
          gstin: '',
          pan: '',
          password: '',
          confirmPassword: '',
        }));
      } else {
        const backendMessage = [data.message, data.error, data.details]
          .find((message) => typeof message === 'string' && message.trim())?.trim() || '';
        if ([400, 409, 422].includes(response.status)) {
          setFieldErrors(mapSignupErrorToFields(backendMessage));
          setError(backendMessage || 'Invalid signup request. Please review your inputs.');
        } else {
          setFieldErrors({ username: '', email: '', password: '', confirmPassword: '' });
          setError(response.status >= 500
            ? 'We could not complete registration right now. Please try again shortly.'
            : backendMessage || `Signup failed (${response.status}).`);
        }
      }
    } catch (error) {
      setFieldErrors({ username: '', email: '', password: '', confirmPassword: '' });
      setError(error.message || 'Unable to sign up right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const isRetailer = role === 'retailer';
  const isPartner = role === 'partner';

  return (
    <div className={`contact-page signup-page theme-${theme}`}>
      <div className="contact-glow contact-glow-one" aria-hidden="true" />
      <div className="contact-glow contact-glow-two" aria-hidden="true" />

      <header className="contact-header">
        <nav className="contact-nav" aria-label="Main navigation">
          <Link to="/" className="contact-brand" aria-label={`${APP_CONFIG.appName} home`}>
            <span className="contact-logo" aria-hidden="true">📦</span>
            <span>
              <strong>{APP_CONFIG.appName}</strong>
              <small>{APP_CONFIG.appTagline}</small>
            </span>
          </Link>

          <div className="contact-nav-actions">
            <div className="contact-theme-switcher" role="group" aria-label="Theme selector">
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
            <Link to="/" className="contact-back">Back to home</Link>
          </div>
        </nav>
      </header>

      <main className="contact-main signup-main">
        <section className="contact-intro signup-intro" aria-labelledby="signup-intro-title">
          <SignupWorkspaceIllustration />
          <span className="contact-eyebrow">A better start for your business</span>
          <h1 id="signup-intro-title">Set up your workspace with confidence.</h1>
          <p>
            Create an account for your shop or CA practice and bring everyday retail operations
            together in one clear workspace.
          </p>

          <div className="signup-benefits">
            <div className="signup-benefit">
              <span aria-hidden="true">▦</span>
              <div><strong>Retail tools together</strong><small>Inventory, billing and ledgers in one workspace.</small></div>
            </div>
            <div className="signup-benefit">
              <span aria-hidden="true">✓</span>
              <div><strong>Choose the right account</strong><small>Options for retailers and CA partners.</small></div>
            </div>
          </div>

          <aside className="signup-ai-note">
            <span className="signup-ai-icon" aria-hidden="true">✦</span>
            <div>
              <strong>AI Buddy is on the way</strong>
              <p>AI development is in progress. AI features are not enabled yet.</p>
            </div>
          </aside>
        </section>

        <section className="contact-form-card signup-form-card" aria-labelledby="signup-form-title">
          <div className="contact-form-heading">
            <span>Get started</span>
            <h2 id="signup-form-title">Create your account</h2>
            <p>Tell us a little about your business to request a workspace.</p>
          </div>
          {successMessage ? (
            <div className="signup-success" role="status" aria-live="polite">
              <span className="signup-success-icon" aria-hidden="true">✓</span>
              <h2>Registration received</h2>
              <p>{successMessage}</p>
              <p>Some accounts require administrator approval before sign-in is available.</p>
              <Link to="/login" className="signup-success-link">Continue to sign in</Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="contact-form signup-form" aria-busy={loading}>
              <div className="input-group">
                <label htmlFor="signup-role">Account type *</label>
                <div className="select-wrapper">
                  <select
                    id="signup-role"
                    name="role"
                    value={role}
                    onChange={(event) => setRole(event.target.value)}
                    className="role-select"
                    disabled={loading}
                  >
                    <option value="retailer">Retailer (Shop Owner)</option>
                    <option value="partner">Partner (CA Professional)</option>
                  </select>
                </div>
                <small className="signup-field-hint">The fields below adjust to your account type.</small>
              </div>

              {error && (
                <div className="error-message" role="alert" aria-live="assertive">
                  <span aria-hidden="true">⚠️</span> {error}
                </div>
              )}

                <div className="input-group">
                  <label htmlFor="signup-business-name">{isRetailer ? 'Shop name' : 'Practice name'} *</label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">{isRetailer ? '🏪' : '🏛️'}</span>
                    <input
                      id="signup-business-name"
                      name="businessName"
                      autoComplete="organization"
                      placeholder={isRetailer ? 'Your shop name' : 'Your practice name'}
                      value={formData.businessName}
                      onChange={handleChange}
                      disabled={loading}
                      required
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="signup-owner-name">Owner / CA name *</label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">👤</span>
                    <input
                      id="signup-owner-name"
                      name="ownerName"
                      autoComplete="name"
                      placeholder="Full name"
                      value={formData.ownerName}
                      onChange={handleChange}
                      disabled={loading}
                      required
                    />
                  </div>
                </div>

                <div className="contact-field-row">
                  <div className="input-group">
                    <label htmlFor="signup-username">Username *</label>
                    <div className="input-wrapper">
                      <span className="input-icon" aria-hidden="true">@</span>
                      <input
                        id="signup-username"
                        name="username"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck="false"
                        placeholder="Choose a username"
                        value={formData.username}
                        onChange={handleChange}
                        className={fieldErrors.username ? 'input-invalid' : ''}
                        aria-invalid={Boolean(fieldErrors.username)}
                        aria-describedby={fieldErrors.username ? 'signup-username-error' : undefined}
                        disabled={loading}
                        required
                      />
                    </div>
                    {fieldErrors.username && <div id="signup-username-error" className="field-error">{fieldErrors.username}</div>}
                  </div>
                  <div className="input-group">
                    <label htmlFor="signup-phone">Phone *</label>
                    <div className="input-wrapper">
                      <span className="input-icon" aria-hidden="true">📱</span>
                      <input
                        id="signup-phone"
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        placeholder="Phone number"
                        value={formData.phone}
                        onChange={handleChange}
                        disabled={loading}
                        required
                      />
                    </div>
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="signup-email">Email *</label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">✉️</span>
                    <input
                      id="signup-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={handleChange}
                      className={fieldErrors.email ? 'input-invalid' : ''}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
                      disabled={loading}
                      required
                    />
                  </div>
                  {fieldErrors.email && <div id="signup-email-error" className="field-error">{fieldErrors.email}</div>}
                </div>

                {isRetailer && (
                  <>
                    <div className="input-group">
                      <label htmlFor="signup-date-of-birth">Owner date of birth <span className="optional-label">(optional)</span></label>
                      <div className="input-wrapper">
                        <span className="input-icon" aria-hidden="true">🎂</span>
                        <input
                          id="signup-date-of-birth"
                          name="dateOfBirth"
                          type="date"
                          max={new Date().toISOString().slice(0, 10)}
                          value={formData.dateOfBirth}
                          onChange={handleChange}
                          disabled={loading}
                        />
                      </div>
                    </div>
                    <div className="input-group">
                      <label htmlFor="signup-gstin">GSTIN <span className="optional-label">(optional)</span></label>
                      <div className="input-wrapper">
                        <span className="input-icon" aria-hidden="true">🆔</span>
                        <input
                          id="signup-gstin"
                          name="gstin"
                          autoCapitalize="characters"
                          spellCheck="false"
                          pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]"
                          maxLength={15}
                          title="Enter a valid 15-character GSTIN, or leave this optional field blank."
                          placeholder="15-character GSTIN"
                          value={formData.gstin}
                          onChange={handleChange}
                          disabled={loading}
                        />
                      </div>
                    </div>
                    <div className="input-group">
                      <label htmlFor="signup-shop-type">Shop type <span className="optional-label">(optional)</span></label>
                      <div className="select-wrapper">
                        <select id="signup-shop-type" name="shopType" value={formData.shopType} onChange={handleChange} disabled={loading}>
                          <option value="">Select shop type</option>
                          <option value="kirana">Kirana / grocery</option>
                          <option value="electronics">Electronics</option>
                          <option value="pharma">Pharma store</option>
                          <option value="medical">Medical store</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {isPartner && (
                  <>
                    <div className="input-group">
                      <label htmlFor="signup-pan">PAN *</label>
                      <div className="input-wrapper">
                        <span className="input-icon" aria-hidden="true">🆔</span>
                        <input
                          id="signup-pan"
                          name="pan"
                          autoCapitalize="characters"
                          spellCheck="false"
                          pattern="[A-Z]{5}[0-9]{4}[A-Z]"
                          placeholder="ABCDE1234F"
                          maxLength={10}
                          title="Enter a valid 10-character PAN."
                          value={formData.pan}
                          onChange={handleChange}
                          disabled={loading}
                          required
                        />
                      </div>
                    </div>
                    <div className="input-group">
                      <label htmlFor="signup-ca-certificate">CA certificate number <span className="optional-label">(optional)</span></label>
                      <div className="input-wrapper">
                        <span className="input-icon" aria-hidden="true">📜</span>
                        <input
                          id="signup-ca-certificate"
                          name="caCertificate"
                          placeholder="Certificate number"
                          value={formData.caCertificate}
                          onChange={handleChange}
                          disabled={loading}
                        />
                      </div>
                    </div>
                    <div className="input-group">
                      <label htmlFor="signup-practice-area">Practice area <span className="optional-label">(optional)</span></label>
                      <div className="select-wrapper">
                        <select id="signup-practice-area" name="practiceArea" value={formData.practiceArea} onChange={handleChange} disabled={loading}>
                          <option value="">Select practice area</option>
                          <option value="gst">GST filing</option>
                          <option value="audit">Audit & compliance</option>
                          <option value="tax">Income tax</option>
                          <option value="all">All services</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                <div className="input-group">
                  <label htmlFor="signup-password">Password *</label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">🔒</span>
                    <input
                      id="signup-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      placeholder="At least 12 characters"
                      value={formData.password}
                      onChange={handleChange}
                      className={fieldErrors.password ? 'input-invalid' : ''}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby="signup-password-checklist"
                      disabled={loading}
                      required
                    />
                  </div>
                  {formData.password.length > 0 && !isPasswordLengthValid && (
                    <div className="field-error">Password must be at least 12 characters long.</div>
                  )}
                  {fieldErrors.password && fieldErrors.password !== 'Password must be at least 12 characters long' && (
                    <div className="field-error">{fieldErrors.password}</div>
                  )}
                  <div id="signup-password-checklist" className="password-checklist" aria-live="polite">
                    <div className={`password-rule ${isPasswordLengthValid ? 'pass' : 'pending'}`}>
                      <span aria-hidden="true">{isPasswordLengthValid ? '✓' : '•'}</span>
                      Password must be at least 12 characters long
                    </div>
                    <div className={`password-rule ${isPasswordMatch ? 'pass' : 'pending'}`}>
                      <span aria-hidden="true">{isPasswordMatch ? '✓' : '•'}</span>
                      Password and confirmation must match
                    </div>
                  </div>
                </div>

                <div className="input-group">
                  <label htmlFor="signup-confirm-password">Confirm password *</label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">🔒</span>
                    <input
                      id="signup-confirm-password"
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Enter the password again"
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      className={fieldErrors.confirmPassword ? 'input-invalid' : ''}
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      aria-describedby={fieldErrors.confirmPassword ? 'signup-confirm-password-error' : undefined}
                      disabled={loading}
                      required
                    />
                  </div>
                  {fieldErrors.confirmPassword && <div id="signup-confirm-password-error" className="field-error">{fieldErrors.confirmPassword}</div>}
                </div>

                <div className="input-group">
                  <label htmlFor="signup-address">Address <span className="optional-label">(optional)</span></label>
                  <div className="input-wrapper">
                    <span className="input-icon" aria-hidden="true">📍</span>
                    <input
                      id="signup-address"
                      name="address"
                      autoComplete="street-address"
                      placeholder="Shop or office address"
                      value={formData.address}
                      onChange={handleChange}
                      disabled={loading}
                    />
                  </div>
                </div>

                <div className="contact-field-row">
                  <div className="input-group">
                    <label htmlFor="signup-city">City <span className="optional-label">(optional)</span></label>
                    <div className="input-wrapper">
                      <span className="input-icon" aria-hidden="true">🏙️</span>
                      <input id="signup-city" name="city" autoComplete="address-level2" value={formData.city} onChange={handleChange} disabled={loading} />
                    </div>
                  </div>
                  <div className="input-group">
                    <label htmlFor="signup-pincode">PIN code <span className="optional-label">(optional)</span></label>
                    <div className="input-wrapper">
                      <span className="input-icon" aria-hidden="true">#</span>
                      <input
                        id="signup-pincode"
                        name="pincode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="postal-code"
                        pattern="[1-9][0-9]{5}"
                        maxLength={6}
                        placeholder="6-digit PIN code"
                        title="Enter a 6-digit Indian PIN code."
                        value={formData.pincode}
                        onChange={handleChange}
                        disabled={loading}
                      />
                    </div>
                  </div>
                </div>

                <button type="submit" className="signup-btn" disabled={loading || !isPasswordLengthValid || !isPasswordMatch}>
                  {loading ? 'Creating account…' : `Create ${isRetailer ? 'retailer' : 'CA partner'} account`}
                </button>
            </form>
          )}

          {!successMessage && (
            <div className="signup-auth-footer">
              <p>Already have an account? <Link to="/login" className="signup-signin-link">Sign in</Link></p>
            </div>
          )}
        </section>
      </main>

      <footer className="contact-footer signup-footer">
        © {APP_CONFIG.footerYear} {APP_CONFIG.appName}. Tools for Indian retailers and accounting partners.
      </footer>
    </div>
  );
};

export default SignupPage;
