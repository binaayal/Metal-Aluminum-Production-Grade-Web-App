import React, { useState } from 'react';
import { Camera, FileText, X } from 'lucide-react';
import * as financeApi from '../../api/finance';

const MAX_BYTES = 5 * 1024 * 1024;

interface Props {
  receiptIds: string[];
  onChange: (ids: string[]) => void;
  max?: number;
}

// Uploads each photo as soon as it's picked; the form then submits only the ids
export const ReceiptPicker: React.FC<Props> = ({ receiptIds, onChange, max = 5 }) => {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError('Receipts can be at most 5 MB.');
      return;
    }
    setUploading(true);
    setError('');
    try {
      const receipt = await financeApi.uploadReceipt(file);
      setNames((n) => ({ ...n, [receipt.id]: file.name }));
      onChange([...receiptIds, receipt.id]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="form-group">
      <span className="form-label">Receipt photos</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
        {receiptIds.map((id) => (
          <span key={id} className="badge badge-completed" style={{ textTransform: 'none' }}>
            <FileText size={12} /> {names[id] || 'receipt'}
            <button type="button" aria-label="Remove receipt" className="btn btn-ghost" style={{ padding: 0 }} onClick={() => onChange(receiptIds.filter((r) => r !== id))}>
              <X size={12} />
            </button>
          </span>
        ))}
        {receiptIds.length < max && (
          <label className="btn btn-secondary" style={{ cursor: uploading ? 'wait' : 'pointer', fontSize: '0.8125rem' }}>
            <Camera size={14} /> {uploading ? 'Uploading...' : 'Add photo or PDF'}
            {/* capture opens the camera directly on phones */}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" hidden disabled={uploading} onChange={pick} />
          </label>
        )}
      </div>
      <span className="form-hint">JPEG, PNG, WebP or PDF, up to 5 MB.</span>
      {error && <span className="form-error">{error}</span>}
    </div>
  );
};

export const ReceiptLinks: React.FC<{ ids: string[] }> = ({ ids }) =>
  ids.length === 0 ? (
    <span className="form-hint">none</span>
  ) : (
    <span style={{ display: 'inline-flex', gap: '0.375rem' }}>
      {ids.map((id, i) => (
        <a key={id} href={financeApi.receiptUrl(id)} target="_blank" rel="noreferrer" style={{ color: '#38bdf8', fontSize: '0.8125rem' }}>
          Receipt {ids.length > 1 ? i + 1 : ''}
        </a>
      ))}
    </span>
  );
