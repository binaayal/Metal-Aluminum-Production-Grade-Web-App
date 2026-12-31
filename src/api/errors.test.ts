import { describe, expect, it } from 'vitest';
import { isStaleChunkError } from './errors';

describe('stale chunk detection (a new version was deployed while the tab was open)', () => {
  it('recognises the browsers’ failed dynamic import messages', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/QuoteList-abc.js'))).toBe(true);
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true); // Safari
    expect(isStaleChunkError(new Error('error loading dynamically imported module'))).toBe(true); // Firefox
  });

  it('leaves ordinary errors alone', () => {
    expect(isStaleChunkError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isStaleChunkError('something else')).toBe(false);
  });
});
