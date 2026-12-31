import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Pencil, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ToastMessage } from '../../components/common/Toast';
import * as inventoryApi from '../../api/inventory';
import * as recipesApi from '../../api/recipes';
import { scrapPercent, type Recipe } from '../../api/recipes';
import { formatQty } from '../../api/purchasing';
import { RecipeEditorModal } from './RecipeEditorModal';

const RecipeTable: React.FC<{ recipe: Recipe }> = ({ recipe }) => (
  <div className="data-table-container">
    <table className="data-table responsive-table">
      <thead>
        <tr><th>Material</th><th style={{ textAlign: 'right' }}>Per unit</th><th style={{ textAlign: 'right' }}>Scrap allowance</th><th style={{ textAlign: 'right' }}>Per unit incl. scrap</th></tr>
      </thead>
      <tbody>
        {recipe.lines.map((l) => (
          <tr key={l.materialId}>
            <td data-label="Material" style={{ fontWeight: 600 }}>{l.materialName}</td>
            <td data-label="Per unit" style={{ textAlign: 'right' }}>{formatQty(l.quantityPerUnit)} {l.unitOfMeasure}</td>
            <td data-label="Scrap" style={{ textAlign: 'right' }}>{scrapPercent(l.scrapBp)}%</td>
            <td data-label="Incl. scrap" style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(l.quantityWithScrap)} {l.unitOfMeasure}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const RecipeDetail: React.FC = () => {
  const { productId } = useParams<{ productId: string }>();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [editing, setEditing] = useState(false);
  const { data: product } = useQuery({ queryKey: ['inventory-item', productId], queryFn: () => inventoryApi.getInventoryItem(productId!), enabled: !!productId });
  const { data } = useQuery({ queryKey: ['recipes', 'product', productId], queryFn: () => recipesApi.getProductRecipes(productId!), enabled: !!productId });
  const manage = can('manageOperations');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['recipes'] });
  const name = product?.name ?? 'Product';
  const current = data?.current ?? null;
  const older = (data?.history ?? []).filter((r) => !r.current);

  const retire = async () => {
    if (!current) return;
    try {
      await recipesApi.retireRecipe(productId!, current.version);
      refresh();
      setToast({ id: Date.now().toString(), type: 'info', title: 'Recipe retired', message: 'New jobs for this product will have no recipe.' });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Not retired', message: err.message });
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link to="/recipes" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> Recipes</Link>
          <h1 className="page-title">
            {name} {current && <span className="badge badge-completed">version {current.version}</span>}
          </h1>
          <p className="page-subtitle">Materials for one {product?.unitOfMeasure ?? 'unit'}.</p>
        </div>
        {manage && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setEditing(true)}>
              {current ? <><Pencil size={16} /> Edit (new version)</> : <><Plus size={16} /> Create recipe</>}
            </button>
            {current && <button className="btn btn-ghost" onClick={retire}><Archive size={16} /> Retire</button>}
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        {current ? (
          <>
            <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
              Version {current.version}, saved {current.createdAt.slice(0, 10)} by {current.createdByName} · used by {current.jobsUsing} job{current.jobsUsing === 1 ? '' : 's'}
              {current.notes && ` · ${current.notes}`}
            </p>
            <RecipeTable recipe={current} />
          </>
        ) : (
          <div className="empty-state">No current recipe. Jobs for this product won't have planned materials{manage ? ' until you create one' : ''}.</div>
        )}
      </div>

      {older.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 0.75rem' }}>Earlier versions</h2>
          {older.map((r) => (
            <details key={r.id} style={{ marginBottom: '0.75rem' }}>
              <summary style={{ cursor: 'pointer' }}>
                Version {r.version} · saved {r.createdAt.slice(0, 10)} by {r.createdByName} · replaced {r.supersededAt?.slice(0, 10)} · used by {r.jobsUsing} job{r.jobsUsing === 1 ? '' : 's'}
              </summary>
              <div style={{ marginTop: '0.5rem' }}><RecipeTable recipe={r} /></div>
            </details>
          ))}
        </div>
      )}

      {editing && (
        <RecipeEditorModal
          productId={productId!}
          productName={name}
          current={current}
          onClose={() => setEditing(false)}
          onSaved={(r) => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: `Version ${r.version} saved`, message: 'New jobs will use it.' });
          }}
        />
      )}
    </div>
  );
};
