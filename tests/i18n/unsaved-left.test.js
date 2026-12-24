// Point 15 D (user 2026-12-25): the message when some changes could not be saved says plainly that a name can be missing or in use, or something else is missing.
import { describe, it, expect } from 'vitest';
import { t, setLang } from '../../src/i18n/strings.js';

describe('"changes were not saved"', () => {
  it('Norwegian, one and several', () => {
    setLang('no');
    expect(t('unsavedLeft', 1)).toBe('1 endring ble ikke lagret. Et navn mangler eller er allerede i bruk, eller noe annet må fylles inn først.');
    expect(t('unsavedLeft', 3)).toBe('3 endringer ble ikke lagret. Et navn mangler eller er allerede i bruk, eller noe annet må fylles inn først.');
  });
  it('English, one and several', () => {
    setLang('en');
    expect(t('unsavedLeft', 1)).toBe('1 change was not saved. A name is missing or already in use, or something else has to be filled in first.');
    expect(t('unsavedLeft', 2)).toBe('2 changes were not saved. A name is missing or already in use, or something else has to be filled in first.');
    setLang('no');
  });
});
