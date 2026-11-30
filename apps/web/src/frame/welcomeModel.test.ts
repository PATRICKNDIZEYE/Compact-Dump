import { describe, expect, it } from 'vitest';

import { shouldWelcome, signatureToHtml } from './welcomeModel';

describe('welcome flow', () => {
  it('opens only while the account is marked pending', () => {
    expect(shouldWelcome({ state: 'pending' })).toBe(true);
    expect(shouldWelcome({ state: 'done' })).toBe(false);
    expect(shouldWelcome({ state: 'skipped' })).toBe(false);
    expect(shouldWelcome(undefined)).toBe(false);
    expect(shouldWelcome(null)).toBe(false);
    expect(shouldWelcome('pending')).toBe(false);
  });

  it('turns signature lines into escaped paragraphs', () => {
    expect(signatureToHtml('Grace Uwase\n  Finance lead \n\n')).toBe('<p>Grace Uwase</p><p>Finance lead</p>');
    expect(signatureToHtml('<b>x</b> & y')).toBe('<p>&lt;b&gt;x&lt;/b&gt; &amp; y</p>');
    expect(signatureToHtml('   ')).toBe('');
  });
});
