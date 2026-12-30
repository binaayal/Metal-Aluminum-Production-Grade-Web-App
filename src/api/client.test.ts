import { describe, expect, it } from 'vitest';
import { PAGE_SIZE, pageParams } from './client';

describe('pageParams', () => {
  it('omits paging when no page is given', () => {
    expect(pageParams()).toEqual({});
  });

  it('maps a 0-based page to limit/offset', () => {
    expect(pageParams(0)).toEqual({ limit: String(PAGE_SIZE), offset: '0' });
    expect(pageParams(2)).toEqual({ limit: String(PAGE_SIZE), offset: String(2 * PAGE_SIZE) });
  });
});
