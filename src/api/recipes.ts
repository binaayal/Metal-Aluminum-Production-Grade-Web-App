import { apiGet, apiPost } from './client';

export interface RecipeLine {
  materialId: string;
  materialName: string;
  unitOfMeasure: string;
  quantityPerUnit: number;
  scrapBp: number; // basis points: 500 = 5%
  quantityWithScrap: number;
}

export interface Recipe {
  id: string;
  finishedGoodId: string;
  finishedGoodName: string;
  unitOfMeasure: string;
  version: number;
  current: boolean;
  notes: string | null;
  createdByName: string;
  createdAt: string;
  supersededAt: string | null;
  jobsUsing: number;
  lines: RecipeLine[];
}

export const getCurrentRecipes = () => apiGet<Recipe[]>('/api/production/recipes');
export const getProductRecipes = (finishedGoodId: string) =>
  apiGet<{ current: Recipe | null; history: Recipe[] }>(`/api/production/recipes/product/${finishedGoodId}`);
export const saveRecipe = (input: {
  finishedGoodId: string;
  replacesVersion: number | null;
  notes?: string;
  lines: Array<{ materialId: string; quantityPerUnit: number; scrapBp?: number }>;
}) => apiPost<Recipe>('/api/production/recipes', input);
export const retireRecipe = (finishedGoodId: string, replacesVersion: number) =>
  apiPost<Recipe>(`/api/production/recipes/product/${finishedGoodId}/retire`, { replacesVersion });

/** 800 → "8"; 750 → "7.5" */
export const scrapPercent = (bp: number) => String(bp / 100);
