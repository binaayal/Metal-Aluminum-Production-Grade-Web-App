import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ListChecks } from 'lucide-react';
import * as inventoryApi from '../../api/inventory';
import * as recipesApi from '../../api/recipes';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';

// Every finished product, with its current recipe (if any)
export const RecipesPage: React.FC = () => {
  const { data: products, isLoading } = useQuery({ queryKey: ['inventory', 'finished-goods-all'], queryFn: () => inventoryApi.getInventoryItems({ type: 'finished_good', limit: 500 }) });
  const { data: recipes = [] } = useQuery({ queryKey: ['recipes', 'current'], queryFn: recipesApi.getCurrentRecipes });
  const byProduct = new Map(recipes.map((r) => [r.finishedGoodId, r]));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><ListChecks size={24} color="#38bdf8" /> {t('recipes.title')}</h1>
          <p className="page-subtitle">{t('recipes.subtitle')}</p>
        </div>
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : !products || products.items.length === 0 ? (
          <div className="empty-state">{t('recipes.noProducts')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>{t('common.product')}</th><th>{t('recipes.col.recipe')}</th><th>{t('recipes.col.materials')}</th><th>{t('recipes.col.lastChanged')}</th></tr>
              </thead>
              <tbody>
                {products.items.map((p) => {
                  const r = byProduct.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td data-label={t('common.product')}><Link to={`/recipes/${p.id}`} style={{ fontWeight: 700, color: '#38bdf8' }}>{p.name}</Link></td>
                      <td data-label={t('recipes.col.recipe')}>{r ? <span className="badge badge-completed">{t('recipes.version', { version: r.version })}</span> : <span className="form-hint">{t('recipes.none')}</span>}</td>
                      <td data-label={t('recipes.col.materials')}>{r ? r.lines.map((l) => l.materialName).join(', ') : '—'}</td>
                      <td data-label={t('recipes.col.lastChanged')}>{r ? t('recipes.changedBy', { date: formatDate(r.createdAt), name: r.createdByName }) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
