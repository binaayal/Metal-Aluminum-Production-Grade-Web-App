import React from 'react';
import { formatETB } from '../../api/money';
import { bpToPercentText, type Totals } from '../../api/pricing';

// Subtotal, VAT, total and deposit for a quote or order
export const PricingSummary: React.FC<{ totals: Totals; compact?: boolean }> = ({ totals, compact }) => {
  if (totals.source === 'none') {
    return <span className="form-hint">Not priced yet: add a unit price to every line.</span>;
  }
  const rows: Array<[string, string, boolean?]> =
    totals.source === 'legacy'
      ? [['Agreed total (Phase 1, VAT not broken out)', formatETB(totals.total!), true]]
      : [
          ['Subtotal (excl. VAT)', formatETB(totals.subtotal!)],
          [`VAT ${bpToPercentText(totals.vatRateBp)}%`, formatETB(totals.vat!)],
          ['Total (incl. VAT)', formatETB(totals.total!), true]
        ];
  if (totals.depositPercent > 0 && totals.depositRequired !== null) {
    rows.push([`Deposit required (${totals.depositPercent}%)`, formatETB(totals.depositRequired)]);
  }
  return (
    <dl className={`pricing-summary ${compact ? 'compact' : ''}`}>
      {rows.map(([label, value, strong]) => (
        <React.Fragment key={label}>
          <dt>{label}</dt>
          <dd className="money" style={{ fontWeight: strong ? 800 : 600 }}>{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};
