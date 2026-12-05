export const DEFAULT_INVOICE_APPEARANCE = Object.freeze({
  templateId: 'classic',
  accentColor: '#1b8d54',
});

export const INVOICE_TEMPLATE_CHOICES = Object.freeze([
  {
    id: 'classic',
    name: 'Classic',
    description: 'The current invoice design, with your chosen accent color.',
  },
  {
    id: 'modern',
    name: 'Modern',
    description: 'A crisp dark header, bold accent, and clean invoice sections.',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'A light, refined layout with a subtle color line and open space.',
  },
]);

const VALID_TEMPLATE_IDS = new Set(INVOICE_TEMPLATE_CHOICES.map(({ id }) => id));
const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i;
const DEFAULT_ACCENT_DARK = '#0f766e';

const normalizeRgb = (color) => {
  const normalized = String(color || '').trim();
  if (!HEX_COLOR_PATTERN.test(normalized)) return null;
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ];
};

const rgbToHex = ([red, green, blue]) => `#${[red, green, blue]
  .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
  .join('')}`;

const relativeLuminance = (rgb) => rgb.reduce((sum, channel, index) => {
  const linear = channel / 255 <= 0.04045
    ? channel / 255 / 12.92
    : ((channel / 255 + 0.055) / 1.055) ** 2.4;
  return sum + linear * [0.2126, 0.7152, 0.0722][index];
}, 0);

const contrastingText = (rgb) => {
  const luminance = relativeLuminance(rgb);
  const darkTextLuminance = relativeLuminance([15, 23, 42]);
  const darkContrast = (luminance + 0.05) / (darkTextLuminance + 0.05);
  const lightContrast = 1.05 / (luminance + 0.05);
  return darkContrast >= lightContrast ? [15, 23, 42] : [255, 255, 255];
};

export const getInvoiceAccentTextColor = (color) => (
  rgbToHex(contrastingText(normalizeRgb(color) || normalizeRgb(DEFAULT_INVOICE_APPEARANCE.accentColor)))
);

export const normalizeInvoiceAppearance = (appearance = {}) => ({
  templateId: VALID_TEMPLATE_IDS.has(appearance?.templateId)
    ? appearance.templateId
    : DEFAULT_INVOICE_APPEARANCE.templateId,
  accentColor: HEX_COLOR_PATTERN.test(String(appearance?.accentColor || '').trim())
    ? appearance.accentColor.trim().toLowerCase()
    : DEFAULT_INVOICE_APPEARANCE.accentColor,
});

export const getInvoiceAppearanceStorageKey = (user = {}) => {
  const account = user && typeof user === 'object' ? user : {};
  const tenantId = account.tenantId ?? account.tenant?.id ?? account.organizationId ?? 'default-tenant';
  const storeId = account.storeId ?? tenantId;
  const userId = account.id
    ?? account.userId
    ?? account.username
    ?? account.userName
    ?? 'current-user';
  return `ib.invoice-appearance.v1:${encodeURIComponent(String(tenantId))}:${encodeURIComponent(String(storeId))}:${encodeURIComponent(String(userId))}`;
};

const getStoredUser = (storage) => {
  const rawUser = storage.getItem('user');
  if (!rawUser) {
    return { username: storage.getItem('username') || 'current-user' };
  }
  try {
    const user = JSON.parse(rawUser);
    return user && typeof user === 'object' && !Array.isArray(user) ? user : {};
  } catch {
    throw new Error('Unable to read the signed-in account for invoice settings.');
  }
};

export const readInvoiceAppearance = (storage = globalThis.localStorage) => {
  if (!storage) return { ...DEFAULT_INVOICE_APPEARANCE };
  const storageKey = getInvoiceAppearanceStorageKey(getStoredUser(storage));
  const serialized = storage.getItem(storageKey);
  if (!serialized) return { ...DEFAULT_INVOICE_APPEARANCE };
  try {
    return normalizeInvoiceAppearance(JSON.parse(serialized));
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { ...DEFAULT_INVOICE_APPEARANCE };
    }
    throw error;
  }
};

export const saveInvoiceAppearance = (appearance, storage = globalThis.localStorage) => {
  if (!storage) throw new Error('Browser storage is unavailable for invoice settings.');
  const normalized = normalizeInvoiceAppearance(appearance);
  const storageKey = getInvoiceAppearanceStorageKey(getStoredUser(storage));
  storage.setItem(storageKey, JSON.stringify(normalized));
  return normalized;
};

export const getInvoiceTemplateClassName = (appearance) => (
  `template-${normalizeInvoiceAppearance(appearance).templateId}`
);

export const getInvoicePdfTheme = (appearance) => {
  const normalized = normalizeInvoiceAppearance(appearance);
  const accent = normalizeRgb(normalized.accentColor);
  const accentText = normalized.accentColor === DEFAULT_INVOICE_APPEARANCE.accentColor
    ? [255, 255, 255]
    : contrastingText(accent);

  if (normalized.templateId === 'modern') {
    return {
      headerFill: [15, 23, 42],
      headerText: [255, 255, 255],
      tableHeaderFill: accent,
      tableHeaderText: accentText,
      accent,
      panelFill: [248, 250, 252],
      border: [226, 232, 240],
      headerAccent: accent,
      minimalHeader: false,
    };
  }

  if (normalized.templateId === 'minimal') {
    return {
      headerFill: [255, 255, 255],
      headerText: [15, 23, 42],
      tableHeaderFill: [255, 255, 255],
      tableHeaderText: [15, 23, 42],
      accent,
      panelFill: [255, 255, 255],
      border: [226, 232, 240],
      headerAccent: accent,
      minimalHeader: true,
    };
  }

  return {
    headerFill: accent,
    headerText: accentText,
    tableHeaderFill: accent,
    tableHeaderText: accentText,
    accent,
    panelFill: [248, 250, 252],
    border: [226, 232, 240],
    headerAccent: null,
    minimalHeader: false,
  };
};

export const getInvoicePreviewCssVariables = (appearance) => {
  const normalized = normalizeInvoiceAppearance(appearance);
  const accent = normalizeRgb(normalized.accentColor);
  const accentDark = normalized.accentColor === DEFAULT_INVOICE_APPEARANCE.accentColor
    ? DEFAULT_ACCENT_DARK
    : rgbToHex(accent.map((channel) => channel * 0.72));
  const textColor = getInvoiceAccentTextColor(normalized.accentColor);
  return `
            :root {
              --invoice-green: ${normalized.accentColor};
              --invoice-accent-dark: ${accentDark};
              --invoice-accent-text: ${textColor};
            }
  `;
};
