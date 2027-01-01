import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DateInput, partsOf, rangeProblem, valueOf } from './DateInput';
import { setLocale } from '../../i18n';

afterEach(async () => {
  await setLocale('en');
});

describe('DateInput (L.3)', () => {
  it('is the browser date picker in English', () => {
    const html = renderToStaticMarkup(<DateInput id="d" value="2027-01-01" min="2026-12-01" onChange={() => {}} required />);
    expect(html).toMatch(/<input[^>]*type="date"[^>]*value="2027-01-01"/);
    expect(html).toContain('min="2026-12-01"');
  });

  it('is day / month / year in the Ethiopian calendar in Amharic, with the Gregorian date beside it', async () => {
    await setLocale('am');
    const html = renderToStaticMarkup(<DateInput id="d" value="2027-01-01" onChange={() => {}} required />);
    expect(html).not.toContain('type="date"');
    expect(html).toMatch(/<select id="d"[^>]*aria-label="ቀን"/);
    expect(html).toMatch(/<option value="23" selected="">23<\/option>/);
    expect(html).toMatch(/<option value="4" selected="">ታኅሣሥ<\/option>/);
    expect(html).toContain('value="2019"');
    expect(html).toContain('2027-01-01');
    expect(html).toContain('እ.ኤ.አ'); // switch to the Gregorian picker
  });

  it('turns the chosen parts into the Gregorian value, and back', () => {
    expect(partsOf('2027-01-01')).toEqual({ day: '23', month: '4', year: '2019' });
    expect(partsOf('')).toEqual({ day: '', month: '', year: '' });
    expect(valueOf({ day: '23', month: '4', year: '2019' })).toBe('2027-01-01');
    expect(valueOf({ day: '', month: '', year: '' })).toBe('');
    expect(valueOf({ day: '23', month: '4', year: '20' })).toBeNull(); // still typing the year
    expect(valueOf({ day: '6', month: '13', year: '2018' })).toBeNull(); // no Pagume 6 that year
  });

  it('explains min and max in the calendar being shown', async () => {
    expect(rangeProblem('2027-01-01', '2027-01-02')).toBe('Choose 2027-01-02 or later');
    expect(rangeProblem('2027-01-03', undefined, '2027-01-02')).toBe('Choose 2027-01-02 or earlier');
    expect(rangeProblem('2027-01-02', '2027-01-02', '2027-01-02')).toBe('');
    expect(rangeProblem('', '2027-01-02')).toBe('');
    await setLocale('am');
    expect(rangeProblem('2027-01-01', '2027-01-02')).toBe('ታኅሣሥ 24፣ 2019 ወይም ከዚያ በኋላ ያለ ቀን ይምረጡ');
  });
});
