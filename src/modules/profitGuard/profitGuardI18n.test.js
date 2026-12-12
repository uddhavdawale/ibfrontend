import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getProfitGuardLanguage,
  getProfitGuardTranslations,
  PROFIT_GUARD_LANGUAGES,
  saveProfitGuardLanguage,
} from './profitGuardI18n.js';

test('stores the selected Marathi or Hindi language and falls back safely', () => {
  const previousWindow = globalThis.window;
  const values = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };

  try {
    assert.equal(saveProfitGuardLanguage('mr'), 'mr');
    assert.equal(getProfitGuardLanguage(), 'mr');
    assert.equal(getProfitGuardTranslations('mr').title, 'नफा आणि साठा मार्गदर्शक');

    assert.equal(saveProfitGuardLanguage('hi'), 'hi');
    assert.equal(getProfitGuardLanguage(), 'hi');
    assert.equal(getProfitGuardTranslations('hi').expenses, 'खर्च');
    assert.equal(saveProfitGuardLanguage('unsupported'), 'en');
    assert.equal(getProfitGuardLanguage(), 'en');
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('provides the same translated labels for every supported language', () => {
  const expectedKeys = Object.keys(getProfitGuardTranslations('en')).sort();
  for (const { value } of PROFIT_GUARD_LANGUAGES) {
    assert.deepEqual(Object.keys(getProfitGuardTranslations(value)).sort(), expectedKeys);
  }
});
