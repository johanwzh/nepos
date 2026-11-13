// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { failureText } from '../../src/ui/shell.js';
import { t } from '../../src/i18n/strings.js';

describe('the message when writing to the project folder failed', () => {
  it('points to synced folders when the file was locked', () => {
    const text = failureText(new DOMException('locked', 'NoModificationAllowedError'));
    expect(text).toContain(t('actionFailed', 'locked'));
    expect(text).toContain(t('fileLockedHint'));
  });

  it('says only what failed for other errors', () => {
    expect(failureText(new Error('disk full'))).toBe(t('actionFailed', 'disk full'));
  });
});
