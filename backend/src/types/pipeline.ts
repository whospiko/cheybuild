import { z } from 'zod';

/**
 * Categories of prebuilt drag-and-drop blocks shown in the beginner palette.
 */
export type BlockCategory =
  | 'trigger'
  | 'source'
  | 'build'
  | 'test'
  | 'deploy'
  | 'notify'
  | 'control';

export type BlockType =
  | 'trigger_manual'
  | 'trigger_git_poll'
  | 'trigger_cron'
  | 'trigger_multibranch'
  | 'git_checkout'
  | 'install_deps'
  | 'run_command'
  | 'run_tests'
  | 'lint_code'
  | 'build_docker'
  | 'security_scan'
  | 'archive_artifacts'
  | 'approval_gate'
  | 'notify_webhook'
  | 'post_action'
  | 'stage_hub'
  | 'sub_env'
  | 'sub_creds'
  | 'sub_task';

export type AgentType = 'any' | 'docker' | 'label';

export interface PipelineAgentConfig {
  type: AgentType;
  dockerImage?: string;
  label?: string;
}

export interface EnvVarItem {
  key: string;
  value: string;
}

export interface PipelineSettings {
  agent: PipelineAgentConfig;
  environment: EnvVarItem[];
  timeoutMinutes: number;
  disableConcurrentBuilds: boolean;
  cleanWorkspaceBeforeBuild: boolean;
  parallelFailFast?: boolean;
  deploymentEnvironments?: string[];
}

export interface PipelineNodePosition {
  x: number;
  y: number;
}

export interface PipelineNode {
  id: string;
  type: BlockType;
  label: string;
  position: PipelineNodePosition;
  config: Record<string, unknown>;
  disabled?: boolean;
  onError?: 'stop' | 'continue';
  whenBranch?: string;
  whenEnv?: string;
  stageEnvironment?: EnvVarItem[];
  credentialsId?: string;
  credentialsVar?: string;
  notes?: string;
}

export interface PipelineEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string;
}

export interface PipelineGraph {
  version: '1.0';
  settings: PipelineSettings;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

export interface PipelineRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  graph: PipelineGraph;
  jenkinsJobName: string;
  createdAt: string;
  updatedAt: string;
}

export type BlockFieldType = 'text' | 'textarea' | 'select' | 'boolean' | 'number';

export interface BlockFieldOption {
  label: string;
  value: string;
}

export interface BlockFieldSchema {
  key: string;
  label: string;
  type: BlockFieldType;
  placeholder?: string;
  helpText: string;
  required?: boolean;
  options?: BlockFieldOption[];
}

export interface BlockDefinition {
  type: BlockType;
  category: BlockCategory;
  title: string;
  shortDescription: string;
  beginnerTip: string;
  icon: string;
  color: string;
  defaultConfig: Record<string, unknown>;
  fields: BlockFieldSchema[];
}

export type TemplateCategory = 'getting-started' | 'parallel-ci' | 'multi-env-cd';

export interface PipelineTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  difficulty: 'Beginner' | 'Intermediate';
  badge: string;
  description: string;
  estimatedTime: string;
  graph: PipelineGraph;
}

export interface DiagnosticMessage {
  severity: 'error' | 'warning' | 'info';
  code: string;
  nodeId?: string;
  message: string;
  hint?: string;
}

export interface CompiledPipeline {
  valid: boolean;
  jenkinsfile: string;
  jobConfigXml: string;
  stagesOrder: string[][];
  diagnostics: DiagnosticMessage[];
}

export type RunTargetMode = 'sandbox' | 'jenkins';
export type RunStatus = 'queued' | 'running' | 'success' | 'failed' | 'aborted';

export interface StageRunState {
  id: string;
  nodeId?: string;
  name: string;
  status: 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  logs?: string;
}

export interface PipelineRunRecord {
  id: string;
  pipelineId: string;
  pipelineName: string;
  targetMode: RunTargetMode;
  status: RunStatus;
  jenkinsBuildNumber?: number;
  jenkinsBuildUrl?: string;
  triggeredBy: string;
  stages: StageRunState[];
  logs: string;
  jenkinsfileSnapshot: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
}

export interface JenkinsConfigRecord {
  url: string;
  username: string;
  hasToken: boolean;
  maskedToken: string;
  defaultFolder?: string;
  updatedAt: string;
}

// Zod schemas for runtime API validation
export const PipelineNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'trigger_manual',
    'trigger_git_poll',
    'trigger_cron',
    'trigger_multibranch',
    'git_checkout',
    'install_deps',
    'run_command',
    'run_tests',
    'lint_code',
    'build_docker',
    'security_scan',
    'archive_artifacts',
    'approval_gate',
    'notify_webhook',
    'post_action',
    'stage_hub',
    'sub_env',
    'sub_creds',
    'sub_task',
  ]),
  label: z.string().min(1).max(80),
  position: z.object({
    x: z.number(),
    y: z.number(),
  }),
  config: z.record(z.unknown()).default({}),
  disabled: z.boolean().optional(),
  onError: z.enum(['stop', 'continue']).optional(),
  whenBranch: z.string().max(100).optional(),
  whenEnv: z.string().max(60).optional(),
  stageEnvironment: z
    .array(
      z.object({
        key: z.string().min(1),
        value: z.string(),
      })
    )
    .optional(),
  credentialsId: z.string().max(120).optional(),
  credentialsVar: z.string().max(80).optional(),
  notes: z.string().max(500).optional(),
});

export const PipelineEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  sourceHandle: z.string().nullable().optional(),
  targetHandle: z.string().nullable().optional(),
  label: z.string().optional(),
});

export const PipelineSettingsSchema = z.object({
  agent: z
    .object({
      type: z.enum(['any', 'docker', 'label']).default('any'),
      dockerImage: z.string().optional(),
      label: z.string().optional(),
    })
    .default({ type: 'any' }),
  environment: z
    .array(
      z.object({
        key: z.string().min(1),
        value: z.string(),
      })
    )
    .default([]),
  timeoutMinutes: z.number().int().min(1).max(1440).default(30),
  disableConcurrentBuilds: z.boolean().default(true),
  cleanWorkspaceBeforeBuild: z.boolean().default(false),
  parallelFailFast: z.boolean().default(false),
  deploymentEnvironments: z.array(z.string().min(1).max(60)).optional(),
});

export const PipelineGraphSchema = z.object({
  version: z.literal('1.0').default('1.0'),
  settings: PipelineSettingsSchema.default({
    agent: { type: 'any' },
    environment: [],
    timeoutMinutes: 30,
    disableConcurrentBuilds: true,
    cleanWorkspaceBeforeBuild: false,
    parallelFailFast: false,
  }),
  nodes: z.array(PipelineNodeSchema),
  edges: z.array(PipelineEdgeSchema),
});

export const CreatePipelineInputSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).default(''),
  graph: PipelineGraphSchema,
  jenkinsJobName: z.string().min(1).max(100).optional(),
});

export const UpdatePipelineInputSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
  graph: PipelineGraphSchema.optional(),
  jenkinsJobName: z.string().min(1).max(100).optional(),
});

export const TriggerRunInputSchema = z.object({
  targetMode: z.enum(['sandbox', 'jenkins']).default('sandbox'),
  triggeredBy: z.string().max(80).default('beginner-user'),
  dryRun: z.boolean().default(false),
  branch: z.string().max(100).optional(),
  targetEnv: z.string().max(60).optional(),
});

export const JenkinsConfigInputSchema = z.object({
  url: z.string().url(),
  username: z.string().min(1),
  token: z.string().min(1),
  defaultFolder: z.string().optional(),
});
