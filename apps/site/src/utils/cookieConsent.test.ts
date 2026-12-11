import assert from 'node:assert/strict';
import test from 'node:test';
import { getConsent, saveConsent, type ConsentLevel } from './cookieConsent';

test('consentimento aceita somente valores reconhecidos e funciona com o armazenamento bloqueado', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored: string | null = 'desconhecido';
  let blocked = false;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => {
        if (blocked) throw new Error('Storage unavailable');
        return stored;
      },
      setItem: (_key: string, value: ConsentLevel) => {
        if (blocked) throw new Error('Storage unavailable');
        stored = value;
      },
    },
  });
  try {
    assert.equal(getConsent(), null);
    saveConsent('essential');
    assert.equal(getConsent(), 'essential');
    blocked = true;
    assert.equal(getConsent(), null);
    saveConsent('all');
    assert.equal(getConsent(), 'all');
    saveConsent('essential');
    assert.equal(getConsent(), 'essential');
    blocked = false;
    saveConsent('all');
    assert.equal(stored, 'all');
    assert.equal(getConsent(), 'all');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
