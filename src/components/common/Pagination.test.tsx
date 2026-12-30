import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Pagination } from './Pagination';

const render = (page: number, total: number) =>
  renderToStaticMarkup(<Pagination page={page} total={total} onPageChange={() => {}} />);

describe('Pagination', () => {
  it('renders nothing when everything fits on one page', () => {
    expect(render(0, 50)).toBe('');
  });

  it('shows the visible range and disables Prev on the first page', () => {
    const html = render(0, 120);
    expect(html).toContain('Showing 1–50 of 120');
    expect(html).toContain('Page 1 of 3');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*?Prev/);
  });

  it('clamps the range and disables Next on the last page', () => {
    const html = render(2, 120);
    expect(html).toContain('Showing 101–120 of 120');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Next/);
  });
});
