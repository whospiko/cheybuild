import {
  BlockDefinition,
  CategoryMeta,
  CompiledPipeline,
  JenkinsConfigPublic,
  JenkinsStatusResponse,
  PipelineGraph,
  PipelineRecord,
  PipelineRunRecord,
  PipelineTemplate,
  RunTargetMode,
} from '../types';

const API_BASE = '/api';

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string; error?: string };
      errMsg = data.message || data.error || errMsg;
    } catch {
      // ignore json parse failure
    }
    throw new Error(errMsg);
  }
  return (await res.json()) as T;
}

export const baasApi = {
  getCatalogBlocks: () =>
    apiFetch<{ categories: CategoryMeta[]; blocks: BlockDefinition[] }>('/catalog/blocks'),

  getTemplates: () => apiFetch<{ templates: PipelineTemplate[] }>('/catalog/templates'),

  listPipelines: () => apiFetch<{ pipelines: PipelineRecord[] }>('/pipelines'),

  createPipeline: (payload: {
    name: string;
    description?: string;
    graph: PipelineGraph;
    jenkinsJobName?: string;
  }) =>
    apiFetch<{ pipeline: PipelineRecord; compiled: CompiledPipeline }>('/pipelines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePipeline: (
    id: string,
    payload: {
      name?: string;
      description?: string;
      graph?: PipelineGraph;
      jenkinsJobName?: string;
    }
  ) =>
    apiFetch<{ pipeline: PipelineRecord; compiled: CompiledPipeline }>(`/pipelines/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deletePipeline: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/pipelines/${id}`, { method: 'DELETE' }),

  duplicatePipeline: (id: string) =>
    apiFetch<{ pipeline: PipelineRecord }>(`/pipelines/${id}/duplicate`, { method: 'POST' }),

  compileGraph: (graph: PipelineGraph, verifyWithJenkins = false) =>
    apiFetch<
      CompiledPipeline & {
        jenkinsValidation?: { checkedWithJenkins: boolean; valid: boolean; messages: string[] } | null;
      }
    >(`/compile?verifyWithJenkins=${verifyWithJenkins ? 'true' : 'false'}`, {
      method: 'POST',
      body: JSON.stringify(graph),
    }),

  importJenkinsfile: (jenkinsfile: string) =>
    apiFetch<{ graph: PipelineGraph; compiled: CompiledPipeline }>('/import/jenkinsfile', {
      method: 'POST',
      body: JSON.stringify({ jenkinsfile }),
    }),

  startRun: (
    pipelineId: string,
    targetMode: RunTargetMode,
    dryRun = false,
    runContext?: { branch?: string; targetEnv?: string }
  ) =>
    apiFetch<{ run: PipelineRunRecord }>(`/pipelines/${pipelineId}/runs`, {
      method: 'POST',
      body: JSON.stringify({
        targetMode,
        dryRun,
        triggeredBy: 'studio-user',
        branch: runContext?.branch,
        targetEnv: runContext?.targetEnv,
      }),
    }),

  testSingleNode: (pipelineId: string, nodeId: string) =>
    apiFetch<{ run: PipelineRunRecord }>(`/pipelines/${pipelineId}/nodes/${nodeId}/test`, {
      method: 'POST',
    }),

  listPipelineRuns: (pipelineId: string) =>
    apiFetch<{ runs: PipelineRunRecord[] }>(`/pipelines/${pipelineId}/runs`),

  stopRun: (runId: string) =>
    apiFetch<{ run: PipelineRunRecord }>(`/runs/${runId}/stop`, { method: 'POST' }),

  getJenkinsStatus: () => apiFetch<JenkinsStatusResponse>('/jenkins/status'),

  getJenkinsConfig: () => apiFetch<{ config: JenkinsConfigPublic | null }>('/jenkins/config'),

  saveJenkinsConfig: (payload: { url: string; username: string; token: string }) =>
    apiFetch<{ config: JenkinsConfigPublic }>('/jenkins/config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testJenkinsConfig: (payload?: { url: string; username: string; token: string }) =>
    apiFetch<JenkinsStatusResponse>('/jenkins/test', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  syncToJenkins: (pipelineId: string) =>
    apiFetch<{ synced: boolean; action: 'created' | 'updated'; jobName: string; jobUrl: string }>(
      `/jenkins/sync/${pipelineId}`,
      { method: 'POST' }
    ),
};
