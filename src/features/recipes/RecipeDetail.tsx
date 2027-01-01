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
import { t, tc } from '../../i18n';
import { formatDate } from '../../i18n/format';

const RecipeTable: React.FC<{ recipe: Recipe }> = ({ recipe }) => (
  <div className="data-table-container">
    <table className="data-table responsive-table">
      <thead>
        <tr><th>{t('common.material')}</th><th style={{ textAlign: 'right' }}>{t('recipes.perUnit')}</th><th style={{ textAlign: 'right' }}>{t('recipes.scrapAllowance')}</th><th style={{ textAlign: 'right' }}>{t('recipes.perUnitInclScrap')}</th></tr>
      </thead>
      <tbody>
        {recipe.lines.map((l) => (
          <tr key={l.materialId}>
            <td data-label={t('common.material')} style={{ fontWeight: 600 }}>{l.materialName}</td>
            <td data-label={t('recipes.perUnit')} style={{ textAlign: 'right' }}>{formatQty(l.quantityPerUnit)} {l.unitOfMeasure}</td>
            <td data-label={t('recipes.scrap')} style={{ textAlign: 'right' }}>{scrapPercent(l.scrapBp)}%</td>
            <td data-label={t('recipes.inclScrap')} style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(l.quantityWithScrap)} {l.unitOfMeasure}</td>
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
  const name = product?.name ?? t('recipes.productFallback');
  const current = data?.current ?? null;
  const older = (data?.history ?? []).filter((r) => !r.current);

  const retire = async () => {
    if (!current) return;
    try {
      await recipesApi.retireRecipe(productId!, current.version);
      refresh();
      setToast({ id: Date.now().toString(), type: 'info', title: t('recipes.retired.title'), message: t('recipes.retired.message') });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('recipes.notRetired'), message: err.message });
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link to="/recipes" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> {t('recipes.title')}</Link>
          <h1 className="page-title">
            {name} {current && <span className="badge badge-completed">{t('recipes.version', { version: current.version })}</span>}
          </h1>
          <p className="page-subtitle">{t('recipes.materialsFor', { unit: product?.unitOfMeasure ?? t('recipes.unitFallback') })}</p>
        </div>
        {manage && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setEditing(true)}>
              {current ? <><Pencil size={16} /> {t('recipes.editNewVersion')}</> : <><Plus size={16} /> {t('recipes.create')}</>}
            </button>
            {current && <button className="btn btn-ghost" onClick={retire}><Archive size={16} /> {t('recipes.retire')}</button>}
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        {current ? (
          <>
            <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
              {t('recipes.currentLine', { version: current.version, date: formatDate(current.createdAt), name: current.createdByName, jobs: tc('recipes.jobs', current.jobsUsing) })}
              {current.notes && ` · ${current.notes}`}
            </p>
            <RecipeTable recipe={current} />
          </>
        ) : (
          <div className="empty-state">{manage ? t('recipes.noCurrentManage') : t('recipes.noCurrent')}</div>
        )}
      </div>

      {older.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 0.75rem' }}>{t('recipes.earlier')}</h2>
          {older.map((r) => (
            <details key={r.id} style={{ marginBottom: '0.75rem' }}>
              <summary style={{ cursor: 'pointer' }}>
                {t('recipes.olderLine', { version: r.version, date: formatDate(r.createdAt), name: r.createdByName, replaced: formatDate(r.supersededAt), jobs: tc('recipes.jobs', r.jobsUsing) })}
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
            setToast({ id: Date.now().toString(), type: 'success', title: t('recipes.saved.title', { version: r.version }), message: t('recipes.saved.message') });
          }}
        />
      )}
    </div>
  );
};
