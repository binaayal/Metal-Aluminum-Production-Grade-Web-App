import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PAGE_SIZE } from '../../api/client';

interface PaginationProps {
  page: number; // 0-based
  total: number;
  onPageChange: (page: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({ page, total, onPageChange }) => {
  if (total <= PAGE_SIZE) return null;

  const pageCount = Math.ceil(total / PAGE_SIZE);
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(total, (page + 1) * PAGE_SIZE);

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 0.25rem 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
      <span>
        Showing {first}–{last} of {total}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button className="btn btn-secondary" onClick={() => onPageChange(page - 1)} disabled={page === 0} style={{ padding: '0.375rem 0.625rem' }}>
          <ChevronLeft size={16} /> Prev
        </button>
        <span>
          Page {page + 1} of {pageCount}
        </span>
        <button className="btn btn-secondary" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount - 1} style={{ padding: '0.375rem 0.625rem' }}>
          Next <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
};
