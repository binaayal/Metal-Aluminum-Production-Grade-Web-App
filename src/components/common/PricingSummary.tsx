import React from 'react';
import { formatETB } from '../../api/money';
import { bpToPercentText, type Totals } from '../../api/pricing';
import { t } from '../../i18n';

// Subtotal, VAT, total and deposit for a quote or order
export const PricingSummary: React.FC<{ totals: Totals; compact?: boolean }> = ({ totals, compact }) => {
  if (totals.source === 'none') {
    return <span className="form-hint">{t('pricing.notPriced')}</span>;
  }
  const rows: Array<[string, string, boolean?]> =
    totals.source === 'legacy'
      ? [[t('pricing.legacyTotal'), formatETB(totals.total!), true]]
      : [
          [t('pricing.subtotal'), formatETB(totals.subtotal!)],
          [t('pricing.vat', { rate: bpToPercentText(totals.vatRateBp) }), formatETB(totals.vat!)],
          [t('pricing.total'), formatETB(totals.total!), true]
        ];
  if (totals.depositPercent > 0 && totals.depositRequired !== null) {
    rows.push([t('pricing.deposit', { percent: totals.depositPercent }), formatETB(totals.depositRequired)]);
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
