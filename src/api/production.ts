import { apiGet, apiPost, apiPatch } from './client';
import type { Job, ProductionRun } from '../types/domain';
import type { CreateJobInput, LogProductionRunInput, UpdateJobInput } from '../schemas/validation';

export async function getJobs(params?: { status?: string; search?: string }): Promise<{ items: Job[]; total: number }> {
  // Don't send 'all' to backend — it only understands valid JobStatus enum values
  const statusParam = params?.status && params.status !== 'all' ? params.status : undefined;
  const result = await apiGet<{ items: Job[]; total: number }>('/api/production/jobs', {
    status: statusParam,
  });
  // Client-side search filter
  const term = params?.search?.trim().toLowerCase();
  if (term) {
    const filtered = result.items.filter(job =>
      [job.description, job.customerName, job.finishedGoodName]
        .some(field => (field || '').toLowerCase().includes(term))
    );
    return { items: filtered, total: filtered.length };
  }
  return result;
}

export async function getJob(id: string): Promise<Job> {
  return apiGet<Job>(`/api/production/jobs/${id}`);
}

export async function createJob(input: CreateJobInput): Promise<Job> {
  return apiPost<Job>('/api/production/jobs', input);
}

export async function updateJob(id: string, input: UpdateJobInput): Promise<Job> {
  return apiPatch<Job>(`/api/production/jobs/${id}`, input);
}

export async function logProductionRun(jobId: string, input: LogProductionRunInput): Promise<ProductionRun> {
  return apiPost<ProductionRun>(`/api/production/jobs/${jobId}/runs`, input);
}
