import { describe, expect, it } from 'vitest';
import { fitWithin, shrinkForUpload } from './shrinkImage';

describe('receipt photos are made smaller before upload', () => {
  it('fits the longest side within 1600 px, keeping proportions', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 }); // portrait phone photo
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 }); // never enlarged
    expect(fitWithin(20000, 10)).toEqual({ width: 1600, height: 1 });
  });

  it('leaves PDFs alone', async () => {
    const pdf = new File(['%PDF-1.4 test'], 'bill.pdf', { type: 'application/pdf' });
    expect(await shrinkForUpload(pdf)).toBe(pdf);
  });
});
