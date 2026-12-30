import { apiGet, apiPost, apiPatch, pageParams } from './client';
import { endOfDay, startOfDay } from './dates';
import type { Job, ProductionRun } from '../types/domain';
import type { CreateJobInput, LogProductionRunInput, UpdateJobInput } from '../schemas/validation';

export async function getJobs(params?: {
  status?: string;
  search?: string;
  orderId?: string;
  from?: string; // YYYY-MM-DD, created on or after (local)
  to?: string; // YYYY-MM-DD, created on or before (local)
  page?: number;
}): Promise<{ items: Job[]; total: number }> {
  // Don't send 'all' to backend — it only understands valid JobStatus enum values
  const statusParam = params?.status && params.status !== 'all' ? params.status : undefined;
  return apiGet<{ items: Job[]; total: number }>('/api/production/jobs', {
    status: statusParam,
    search: params?.search,
    orderId: params?.orderId,
    from: startOfDay(params?.from),
    to: endOfDay(params?.to),
    ...pageParams(params?.page)
  });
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
