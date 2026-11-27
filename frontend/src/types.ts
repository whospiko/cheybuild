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

export interface PipelineSettings {
  agent: {
    type: 'any' | 'docker' | 'label';
    dockerImage?: string;
    label?: string;
  };
  environment: Array<{ key: string; value: string }>;
  timeoutMinutes: number;
  disableConcurrentBuilds: boolean;
  cleanWorkspaceBeforeBuild: boolean;
  parallelFailFast?: boolean;
  deploymentEnvironments?: string[];
}

export interface PipelineNode {
  id: string;
  type: BlockType;
  label: string;
  position: { x: number; y: number };
  config: Record<string, unknown>;
  disabled?: boolean;
  onError?: 'stop' | 'continue';
  whenBranch?: string;
  whenEnv?: string;
  stageEnvironment?: Array<{ key: string; value: string }>;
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

export interface BlockFieldSchema {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'boolean' | 'number';
  placeholder?: string;
  helpText: string;
  required?: boolean;
  options?: Array<{ label: string; value: string }>;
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

export interface CategoryMeta {
  id: BlockCategory;
  label: string;
  description: string;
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

export interface JenkinsStatusResponse {
  configured?: boolean;
  connected: boolean;
  url: string | null;
  jenkinsVersion?: string;
  nodeDescription?: string;
  numExecutors?: number;
  installedPlugins?: Array<{ shortName: string; version: string; active: boolean }>;
  missingRecommendedPlugins?: string[];
  error?: string;
}

export interface JenkinsConfigPublic {
  url: string;
  username: string;
  hasToken: boolean;
  maskedToken: string;
  defaultFolder?: string;
  updatedAt: string;
}
