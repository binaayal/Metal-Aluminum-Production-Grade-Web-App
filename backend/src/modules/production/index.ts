// Production module — public barrel export
export {
  listJobs,
  getJob,
  createJob,
  updateJob,
  logProductionRun,
  getJobStatus,
  listCurrentRecipes,
  getProductRecipes,
  saveRecipe,
  retireRecipe,
  getJobCosts,
  materialCostByOrder,
  reserveJobMaterials,
  jobMaterialStatus,
  jobsForOrder,
} from './service.js';

export type { JobResponse, ProductionRunResponse, MaterialConsumedResponse } from './types.js';
