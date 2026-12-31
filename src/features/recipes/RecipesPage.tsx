import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ListChecks } from 'lucide-react';
import * as inventoryApi from '../../api/inventory';
import * as recipesApi from '../../api/recipes';

// Every finished product, with its current recipe (if any)
export const RecipesPage: React.FC = () => {
  const { data: products, isLoading } = useQuery({ queryKey: ['inventory', 'finished-goods-all'], queryFn: () => inventoryApi.getInventoryItems({ type: 'finished_good', limit: 500 }) });
  const { data: recipes = [] } = useQuery({ queryKey: ['recipes', 'current'], queryFn: recipesApi.getCurrentRecipes });
  const byProduct = new Map(recipes.map((r) => [r.finishedGoodId, r]));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><ListChecks size={24} color="#38bdf8" /> Recipes</h1>
          <p className="page-subtitle">What goes into one unit of each product. Jobs use the recipe to plan materials, and you compare that plan with what was actually used.</p>
        </div>
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">Loading…</div>
        ) : !products || products.items.length === 0 ? (
          <div className="empty-state">No finished products yet. Add them under Inventory first.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Product</th><th>Recipe</th><th>Materials</th><th>Last changed</th></tr>
              </thead>
              <tbody>
                {products.items.map((p) => {
                  const r = byProduct.get(p.id);
                  return (
                    <tr key={p.id}>
                      <td data-label="Product"><Link to={`/recipes/${p.id}`} style={{ fontWeight: 700, color: '#38bdf8' }}>{p.name}</Link></td>
                      <td data-label="Recipe">{r ? <span className="badge badge-completed">version {r.version}</span> : <span className="form-hint">none</span>}</td>
                      <td data-label="Materials">{r ? r.lines.map((l) => l.materialName).join(', ') : '—'}</td>
                      <td data-label="Last changed">{r ? `${r.createdAt.slice(0, 10)} by ${r.createdByName}` : '—'}</td>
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
