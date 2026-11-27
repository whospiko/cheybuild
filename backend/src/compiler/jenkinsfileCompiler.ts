import { BLOCK_MAP } from '../catalog/blocks.js';
import {
  CompiledPipeline,
  DiagnosticMessage,
  PipelineEdge,
  PipelineGraph,
  PipelineNode,
} from '../types/pipeline.js';

const TRIGGER_TYPES = new Set([
  'trigger_manual',
  'trigger_git_poll',
  'trigger_cron',
  'trigger_multibranch',
]);
const POST_TYPES = new Set(['post_action']);
export const SUB_NODE_TYPES = new Set(['sub_env', 'sub_creds', 'sub_task']);

export interface StageAttachments {
  envVars: Array<{ key: string; value: string }>;
  dockerImage?: string;
  credentials: Array<{ envVar: string; credentialsId: string }>;
  tasks: PipelineNode[];
}

/**
 * Collects circular sub-nodes (`sub_env`, `sub_creds`, `sub_task`) wired to parent
 * hubs/stages (regardless of drag direction) without duplicating graph parsing.
 */
export function collectStageAttachments(
  nodes: PipelineNode[],
  edges: PipelineEdge[]
): { attachments: Map<string, StageAttachments>; attachedSubIds: Set<string> } {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const attachments = new Map<string, StageAttachments>();
  const attachedSubIds = new Set<string>();

  const ensure = (parentId: string): StageAttachments => {
    let entry = attachments.get(parentId);
    if (!entry) {
      entry = { envVars: [], credentials: [], tasks: [] };
      attachments.set(parentId, entry);
    }
    return entry;
  };

  for (const edge of edges) {
    const src = nodeById.get(edge.source);
    const tgt = nodeById.get(edge.target);
    if (!src || !tgt) continue;

    let parent: PipelineNode | null = null;
    let sub: PipelineNode | null = null;
    if (SUB_NODE_TYPES.has(tgt.type) && !SUB_NODE_TYPES.has(src.type)) {
      parent = src;
      sub = tgt;
    } else if (SUB_NODE_TYPES.has(src.type) && !SUB_NODE_TYPES.has(tgt.type)) {
      parent = tgt;
      sub = src;
    }
    if (!parent || !sub) continue;

    attachedSubIds.add(sub.id);
    if (sub.disabled) continue;
    const entry = ensure(parent.id);
    const cfg = sub.config ?? {};

    if (sub.type === 'sub_env') {
      const tEnv = asStr(cfg.targetEnv, '').trim();
      if (tEnv) entry.envVars.push({ key: 'TARGET_ENV', value: tEnv });
      const img = asStr(cfg.dockerImage, '').trim();
      if (img) entry.dockerImage = img;
      const rawExtra = asStr(cfg.extraVars, '');
      for (const line of rawExtra.split(/\r?\n/)) {
        const clean = line.trim();
        if (!clean || clean.startsWith('#')) continue;
        const eq = clean.indexOf('=');
        if (eq > 0) {
          entry.envVars.push({
            key: clean.slice(0, eq).trim(),
            value: clean.slice(eq + 1).trim(),
          });
        }
      }
    } else if (sub.type === 'sub_creds') {
      const credentialsId = asStr(cfg.credentialsId, '').trim();
      const envVar = asStr(cfg.envVar, 'DEPLOY_CREDS').trim() || 'DEPLOY_CREDS';
      if (credentialsId) entry.credentials.push({ envVar, credentialsId });
    } else if (sub.type === 'sub_task') {
      entry.tasks.push(sub);
    }
  }

  for (const entry of attachments.values()) {
    entry.tasks.sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
  }

  return { attachments, attachedSubIds };
}

/**
 * Computes effective `when { branch ... }` patterns for each stage node, combining
 * explicit `node.whenBranch` overrides with branch patterns inherited from upstream
 * branch-scoped triggers (`trigger_git_poll` / `trigger_multibranch`).
 */
export function computeEffectiveStageBranches(
  nodes: PipelineNode[],
  edges: PipelineEdge[]
): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (adj.has(e.source) && adj.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.push(e.target);
    }
  }

  const getTriggerPatterns = (t: PipelineNode): string[] | null => {
    if (t.whenBranch?.trim()) return [t.whenBranch.trim()];
    if (t.type === 'trigger_git_poll') {
      const bp = typeof t.config?.branchPattern === 'string' ? t.config.branchPattern.trim() : '';
      return bp ? bp.split(/[\s,]+/).filter(Boolean) : null;
    }
    if (t.type === 'trigger_multibranch') {
      const inc = typeof t.config?.branchIncludes === 'string' ? t.config.branchIncludes.trim() : '';
      if (!inc || inc === '*') return null;
      return inc.split(/[\s,]+/).filter(Boolean);
    }
    return null;
  };

  const reaching = new Map<string, { hasUnscoped: boolean; patterns: Set<string> }>();
  for (const n of nodes) {
    if (!TRIGGER_TYPES.has(n.type)) {
      reaching.set(n.id, { hasUnscoped: false, patterns: new Set() });
    }
  }

  for (const t of nodes) {
    if (!TRIGGER_TYPES.has(t.type)) continue;
    const tPatterns = getTriggerPatterns(t);
    const visited = new Set<string>([t.id]);
    const queue: string[] = [...(adj.get(t.id) ?? [])];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const entry = reaching.get(curr);
      if (entry) {
        if (tPatterns === null) {
          entry.hasUnscoped = true;
        } else {
          for (const p of tPatterns) entry.patterns.add(p);
        }
      }
      for (const nxt of adj.get(curr) ?? []) {
        if (!visited.has(nxt)) queue.push(nxt);
      }
    }
  }

  const result = new Map<string, string[]>();
  for (const n of nodes) {
    if (TRIGGER_TYPES.has(n.type)) continue;
    if (n.whenBranch?.trim()) {
      result.set(n.id, [n.whenBranch.trim()]);
      continue;
    }
    const r = reaching.get(n.id);
    if (r && !r.hasUnscoped && r.patterns.size > 0) {
      result.set(n.id, Array.from(r.patterns));
    } else {
      result.set(n.id, []);
    }
  }
  return result;
}

/**
 * Escapes text for safe inclusion inside Groovy single-quoted string literals.
 */
function escapeGroovySingle(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Escapes text for Groovy double-quoted string literals while preserving Jenkins ${VAR} interpolation.
 */
function escapeGroovyDouble(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Escapes text for safe embedding inside XML elements.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Sanitizes a user-provided stage name so it is unique and readable in Jenkins Stage View.
 */
function uniqueStageName(raw: string, used: Set<string>): string {
  const base = raw.trim() || 'Stage';
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${base} (${counter})`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

function asStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function asBool(val: unknown, fallback = false): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function asNum(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

/**
 * Wraps a shell command cleanly for Jenkins `sh`, handling subdirectories and multi-line scripts.
 */
function renderShellStep(command: string, workingDir: string, indent: string): string[] {
  const trimmedCmd = command.trim() || 'echo "No command configured"';
  const dir = workingDir.trim();
  const lines: string[] = [];

  const innerIndent = dir && dir !== '.' ? `${indent}    ` : indent;
  if (dir && dir !== '.') {
    lines.push(`${indent}dir('${escapeGroovySingle(dir)}') {`);
  }

  if (trimmedCmd.includes('\n')) {
    const safeMulti = trimmedCmd.replace(/'''/g, "\\'\\'\\'");
    lines.push(`${innerIndent}sh '''`);
    for (const line of safeMulti.split('\n')) {
      lines.push(`${innerIndent}    ${line}`);
    }
    lines.push(`${innerIndent}'''`);
  } else {
    lines.push(`${innerIndent}sh '${escapeGroovySingle(trimmedCmd)}'`);
  }

  if (dir && dir !== '.') {
    lines.push(`${indent}}`);
  }
  return lines;
}

/**
 * Renders the Jenkins Declarative steps inside a single stage block.
 */
function renderStageSteps(node: PipelineNode, indent: string): string[] {
  const cfg = node.config ?? {};

  switch (node.type) {
    case 'git_checkout': {
      const repoUrl = asStr(cfg.repoUrl, 'https://github.com/octocat/Hello-World.git');
      const branch = asStr(cfg.branch, 'main');
      const shallow = asBool(cfg.shallowClone, true);
      if (shallow) {
        return [
          `${indent}checkout([`,
          `${indent}    $class: 'GitSCM',`,
          `${indent}    branches: [[name: '*/${escapeGroovySingle(branch)}']],`,
          `${indent}    extensions: [[$class: 'CloneOption', shallow: true, depth: 1]],`,
          `${indent}    userRemoteConfigs: [[url: '${escapeGroovySingle(repoUrl)}']]`,
          `${indent}])`,
        ];
      }
      return [`${indent}git branch: '${escapeGroovySingle(branch)}', url: '${escapeGroovySingle(repoUrl)}'`];
    }

    case 'install_deps': {
      const eco = asStr(cfg.ecosystem, 'node-npm');
      const dir = asStr(cfg.workingDir, '.');
      const cmdMap: Record<string, string> = {
        'node-npm': 'if [ -f package-lock.json ]; then npm ci; else npm install; fi',
        'node-bun': 'bun install',
        'python-pip': 'pip install -r requirements.txt',
        'java-maven': 'mvn dependency:resolve -B',
        'go-mod': 'go mod download',
      };
      return renderShellStep(cmdMap[eco] ?? 'npm install', dir, indent);
    }

    case 'lint_code': {
      const tool = asStr(cfg.tool, 'npm-lint');
      const failOnError = asBool(cfg.failOnError, true);
      const cmdMap: Record<string, string> = {
        'npm-lint': 'npm run lint',
        'python-ruff': 'ruff check .',
        'java-checkstyle': 'mvn checkstyle:check',
        'tsc-check': 'npx tsc --noEmit',
      };
      const baseCmd = cmdMap[tool] ?? 'npm run lint';
      const cmd = failOnError ? baseCmd : `${baseCmd} || echo "Lint warnings detected (non-blocking)"`;
      return renderShellStep(cmd, '.', indent);
    }

    case 'run_tests': {
      const framework = asStr(cfg.framework, 'npm-test');
      const customCmd = asStr(cfg.customCommand, '');
      const retryCount = Math.min(3, Math.max(0, Math.floor(asNum(cfg.retryCount, 0))));
      const cmdMap: Record<string, string> = {
        'npm-test': 'npm test',
        'python-pytest': 'pytest',
        'java-maven': 'mvn test',
        'go-test': 'go test ./...',
        custom: customCmd || 'echo "Set a custom test command"',
      };
      const innerSteps = renderShellStep(
        cmdMap[framework] ?? 'npm test',
        '.',
        retryCount > 0 ? `${indent}    ` : indent
      );
      if (retryCount > 0) {
        return [`${indent}retry(${retryCount + 1}) {`, ...innerSteps, `${indent}}`];
      }
      return innerSteps;
    }

    case 'security_scan': {
      const scanner = asStr(cfg.scanner, 'npm-audit');
      const blockOnHigh = asBool(cfg.blockOnHigh, false);
      const cmdMap: Record<string, string> = {
        'npm-audit': 'npm audit --audit-level=high',
        'pip-audit': 'pip-audit',
        'trivy-fs': 'trivy fs --exit-code 1 --severity HIGH,CRITICAL .',
      };
      const baseCmd = cmdMap[scanner] ?? 'npm audit --audit-level=high';
      const cmd = blockOnHigh ? baseCmd : `${baseCmd} || echo "Security findings logged (non-blocking)"`;
      return renderShellStep(cmd, '.', indent);
    }

    case 'build_docker': {
      const image = asStr(cfg.imageName, 'my-app').trim() || 'my-app';
      const tag = asStr(cfg.tag, 'latest').trim() || 'latest';
      const dockerfile = asStr(cfg.dockerfile, 'Dockerfile').trim() || 'Dockerfile';
      const push = asBool(cfg.pushToRegistry, false);
      const lines = [
        `${indent}sh "docker build -f ${escapeGroovyDouble(dockerfile)} -t ${escapeGroovyDouble(image)}:${escapeGroovyDouble(tag)} ."`,
      ];
      if (push) {
        lines.push(`${indent}sh "docker push ${escapeGroovyDouble(image)}:${escapeGroovyDouble(tag)}"`);
      }
      return lines;
    }

    case 'run_command': {
      const command = asStr(cfg.command, 'echo "Hello Jenkins"');
      const workingDir = asStr(cfg.workingDir, '.');
      return renderShellStep(command, workingDir, indent);
    }

    case 'approval_gate': {
      const message = asStr(cfg.message, 'Approve to continue?');
      const okLabel = asStr(cfg.okLabel, 'Approve');
      return [
        `${indent}input message: '${escapeGroovySingle(message)}', ok: '${escapeGroovySingle(okLabel)}'`,
      ];
    }

    case 'archive_artifacts': {
      const pattern = asStr(cfg.pattern, 'dist/**');
      const allowEmpty = asBool(cfg.allowEmpty, true);
      return [
        `${indent}archiveArtifacts artifacts: '${escapeGroovySingle(pattern)}', allowEmptyArchive: ${allowEmpty}, fingerprint: true`,
      ];
    }

    case 'notify_webhook': {
      const channelType = asStr(cfg.channelType, 'console');
      const webhookUrl = asStr(cfg.webhookUrl, '');
      const message = asStr(cfg.message, 'Pipeline finished!');
      if (channelType === 'webhook' && webhookUrl.trim()) {
        return [
          `${indent}sh """curl -sS -X POST -H 'Content-Type: application/json' -d '{"text":"${escapeGroovyDouble(message)}"}' '${escapeGroovySingle(webhookUrl)}' || true"""`,
        ];
      }
      return [`${indent}echo "${escapeGroovyDouble(message)}"`];
    }

    case 'sub_task': {
      const command = asStr(cfg.command, 'echo "Running sub-task step..."');
      const workingDir = asStr(cfg.workingDir, '.');
      return renderShellStep(command, workingDir, indent);
    }

    default:
      return [`${indent}echo 'Running ${escapeGroovySingle(node.label)}'`];
  }
}

/**
 * Validates node fields against the block catalog and returns beginner-friendly diagnostics.
 */
function validateNodeConfig(node: PipelineNode): DiagnosticMessage[] {
  const diagnostics: DiagnosticMessage[] = [];
  const def = BLOCK_MAP.get(node.type);
  if (!def) {
    diagnostics.push({
      severity: 'error',
      code: 'UNKNOWN_BLOCK',
      nodeId: node.id,
      message: `Block "${node.label}" has an unknown type (${node.type}).`,
      hint: 'Remove this block and drag a valid block from the left palette.',
    });
    return diagnostics;
  }

  for (const field of def.fields) {
    if (!field.required) continue;
    const raw = node.config?.[field.key];
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'MISSING_REQUIRED_FIELD',
        nodeId: node.id,
        message: `"${node.label}" is missing "${field.label}".`,
        hint: field.helpText,
      });
    }
  }

  if (node.type === 'run_tests' && node.config?.framework === 'custom') {
    const customCmd = asStr(node.config?.customCommand, '').trim();
    if (!customCmd) {
      diagnostics.push({
        severity: 'error',
        code: 'MISSING_CUSTOM_TEST_CMD',
        nodeId: node.id,
        message: `"${node.label}" uses Custom Test Runner but no command was entered.`,
        hint: 'Fill in "Custom Command" or pick a preset framework like npm test or pytest.',
      });
    }
  }

  return diagnostics;
}

/**
 * Computes topological execution waves (layers) for stage nodes so connected
 * branches naturally run in order, and sibling branches run in Jenkins `parallel`.
 */
function sortStageWaves(
  stageNodes: PipelineNode[],
  edges: PipelineEdge[]
): { waves: PipelineNode[][]; hasCycle: boolean; disconnectedIds: string[] } {
  const stageIds = new Set(stageNodes.map((n) => n.id));
  const nodeById = new Map(stageNodes.map((n) => [n.id, n]));

  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const degreeTotal = new Map<string, number>();

  for (const n of stageNodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
    degreeTotal.set(n.id, 0);
  }

  for (const edge of edges) {
    if (stageIds.has(edge.source) && stageIds.has(edge.target) && edge.source !== edge.target) {
      adj.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
      degreeTotal.set(edge.source, (degreeTotal.get(edge.source) ?? 0) + 1);
      degreeTotal.set(edge.target, (degreeTotal.get(edge.target) ?? 0) + 1);
    }
  }

  const waves: PipelineNode[][] = [];
  let queue = stageNodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);

  let visited = 0;

  while (queue.length > 0) {
    waves.push(queue);
    const nextIds: string[] = [];
    for (const node of queue) {
      visited += 1;
      for (const target of adj.get(node.id) ?? []) {
        const nextDeg = (inDegree.get(target) ?? 0) - 1;
        inDegree.set(target, nextDeg);
        if (nextDeg === 0) {
          nextIds.push(target);
        }
      }
    }
    queue = nextIds
      .map((id) => nodeById.get(id)!)
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  }

  const disconnectedIds =
    stageNodes.length > 1
      ? stageNodes
          .filter((n) => {
            const hasStageConn = (degreeTotal.get(n.id) ?? 0) > 0;
            const hasAnyConn = edges.some((e) => e.source === n.id || e.target === n.id);
            return !hasStageConn && !hasAnyConn;
          })
          .map((n) => n.id)
      : [];

  return {
    waves,
    hasCycle: visited < stageNodes.length,
    disconnectedIds,
  };
}

/**
 * Compiles a visual drag-and-drop PipelineGraph into:
 * 1. A valid Declarative Jenkinsfile
 * 2. A Jenkins WorkflowJob config.xml
 * 3. Beginner-friendly validation diagnostics
 */
export function compilePipelineGraph(graph: PipelineGraph): CompiledPipeline {
  const diagnostics: DiagnosticMessage[] = [];

  const triggerNodes = graph.nodes.filter((n) => TRIGGER_TYPES.has(n.type));
  const postNodes = graph.nodes.filter((n) => POST_TYPES.has(n.type));
  const subNodes = graph.nodes.filter((n) => SUB_NODE_TYPES.has(n.type));
  const stageNodes = graph.nodes.filter(
    (n) => !TRIGGER_TYPES.has(n.type) && !POST_TYPES.has(n.type) && !SUB_NODE_TYPES.has(n.type)
  );
  const { attachments, attachedSubIds } = collectStageAttachments(graph.nodes, graph.edges);

  for (const node of graph.nodes) {
    if (node.disabled) continue;
    diagnostics.push(...validateNodeConfig(node));
  }

  for (const sub of subNodes) {
    if (!attachedSubIds.has(sub.id)) {
      diagnostics.push({
        severity: 'warning',
        code: 'DISCONNECTED_SUB_NODE',
        nodeId: sub.id,
        message: `"${sub.label}" sub-node is not attached to a Stage Orchestrator bottom port.`,
        hint: 'Drag a wire from a Stage Orchestrator bottom diamond port down to this circular sub-node.',
      });
    }
  }

  if (stageNodes.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'NO_STAGES',
      message: 'Your pipeline needs at least one build or test block.',
      hint: 'Drag a block like "Download Code", "Run Automated Tests", or "Run Shell Step" onto the canvas.',
    });
  }

  if (graph.settings.agent.type === 'docker' && !graph.settings.agent.dockerImage?.trim()) {
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_DOCKER_AGENT_IMAGE',
      message: 'Docker execution agent is selected, but no Docker image name is specified.',
      hint: 'Enter an image such as "node:22-alpine" or switch Agent back to "Any Available".',
    });
  }

  if (graph.settings.agent.type === 'label' && !graph.settings.agent.label?.trim()) {
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_AGENT_LABEL',
      message: 'Custom Agent Label is selected, but the label is empty.',
      hint: 'Enter a Jenkins agent label like "linux" or switch to "Any Available".',
    });
  }

  const { waves, hasCycle, disconnectedIds } = sortStageWaves(stageNodes, graph.edges);

  if (hasCycle) {
    diagnostics.push({
      severity: 'error',
      code: 'CYCLE_DETECTED',
      message: 'Your pipeline connections form a loop (cycle), which Jenkins cannot run.',
      hint: 'Click and delete one of the backward arrows so blocks flow strictly from start to finish.',
    });
  }

  for (const id of disconnectedIds) {
    const node = stageNodes.find((n) => n.id === id);
    if (node) {
      diagnostics.push({
        severity: 'warning',
        code: 'DISCONNECTED_BLOCK',
        nodeId: id,
        message: `"${node.label}" is not connected to any other block.`,
        hint: 'Drag a connector arrow to link this block into your pipeline flow.',
      });
    }
  }

  // Render Jenkinsfile even if warnings exist; if cycle exists, fallback order for preview
  const effectiveWaves = hasCycle ? [stageNodes] : waves;
  const usedStageNames = new Set<string>();
  const stagesOrder: string[][] = [];

  const lines: string[] = [
    '// Generated by CheyBuild Studio (BaaS)',
    '// Build visually with prebuilt blocks — zero manual Groovy required!',
    'pipeline {',
  ];

  // Agent block
  if (graph.settings.agent.type === 'docker') {
    const img = escapeGroovySingle(graph.settings.agent.dockerImage?.trim() || 'alpine:latest');
    lines.push('    agent {');
    lines.push(`        docker { image '${img}' }`);
    lines.push('    }');
  } else if (graph.settings.agent.type === 'label') {
    const lbl = escapeGroovySingle(graph.settings.agent.label?.trim() || 'linux');
    lines.push(`    agent { label '${lbl}' }`);
  } else {
    lines.push('    agent any');
  }

  // Options block
  lines.push('');
  lines.push('    options {');
  lines.push(`        timeout(time: ${graph.settings.timeoutMinutes || 30}, unit: 'MINUTES')`);
  if (graph.settings.disableConcurrentBuilds) {
    lines.push('        disableConcurrentBuilds()');
  }
  lines.push('        timestamps()');
  lines.push('    }');

  // Triggers block (deduplicated when multiple branch triggers share the same schedule)
  const triggerLines: string[] = [];
  const seenTriggerDirectives = new Set<string>();
  for (const t of triggerNodes) {
    let directive = '';
    if (t.type === 'trigger_git_poll') {
      const interval = asStr(t.config?.interval, 'H/5 * * * *');
      directive = `        pollSCM('${escapeGroovySingle(interval)}')`;
    } else if (t.type === 'trigger_cron') {
      const cron = asStr(t.config?.cron, 'H 2 * * *');
      directive = `        cron('${escapeGroovySingle(cron)}')`;
    } else if (t.type === 'trigger_multibranch') {
      const interval = asStr(t.config?.scanInterval, 'H/5 * * * *');
      directive = `        pollSCM('${escapeGroovySingle(interval)}')`;
    }
    if (directive && !seenTriggerDirectives.has(directive)) {
      seenTriggerDirectives.add(directive);
      triggerLines.push(directive);
    }
  }
  if (triggerLines.length > 0) {
    lines.push('');
    lines.push('    triggers {');
    lines.push(...triggerLines);
    lines.push('    }');
  }

  // Parameters block (for Parameterized Multi-Environment promotion pipelines)
  const deployEnvs = (graph.settings.deploymentEnvironments ?? [])
    .map((e) => e.trim())
    .filter((e) => e.length > 0);
  if (deployEnvs.length > 0) {
    const quotedChoices = deployEnvs.map((e) => `'${escapeGroovySingle(e)}'`).join(', ');
    lines.push('');
    lines.push('    parameters {');
    lines.push(
      `        choice(name: 'TARGET_ENV', choices: [${quotedChoices}], description: 'Target deployment environment')`
    );
    lines.push('    }');
  }

  // Environment block
  const validEnv = (graph.settings.environment ?? []).filter((e) => e.key.trim().length > 0);
  if (validEnv.length > 0) {
    lines.push('');
    lines.push('    environment {');
    for (const env of validEnv) {
      const cleanKey = env.key.trim().replace(/[^A-Za-z0-9_]/g, '_');
      lines.push(`        ${cleanKey} = '${escapeGroovySingle(env.value)}'`);
    }
    lines.push('    }');
  }

  // Stages block
  lines.push('');
  lines.push('    stages {');

  if (graph.settings.cleanWorkspaceBeforeBuild) {
    lines.push("        stage('Clean Workspace') {");
    lines.push('            steps {');
    lines.push('                cleanWs()');
    lines.push('            }');
    lines.push('        }');
  }

  const effectiveBranchesMap = computeEffectiveStageBranches(graph.nodes, graph.edges);

  const renderSingleStage = (node: PipelineNode, stageName: string, indent: string) => {
    lines.push(`${indent}stage('${escapeGroovySingle(stageName)}') {`);
    const branchRules = effectiveBranchesMap.get(node.id) ?? [];
    const envRule = node.whenEnv?.trim();
    if (node.disabled) {
      lines.push(`${indent}    // Disabled in CheyBuild Studio`);
      lines.push(`${indent}    when { expression { return false } }`);
    } else if (branchRules.length > 0 && envRule) {
      lines.push(`${indent}    when {`);
      lines.push(`${indent}        allOf {`);
      if (branchRules.length === 1) {
        lines.push(`${indent}            branch '${escapeGroovySingle(branchRules[0])}'`);
      } else {
        lines.push(`${indent}            anyOf {`);
        for (const b of branchRules) {
          lines.push(`${indent}                branch '${escapeGroovySingle(b)}'`);
        }
        lines.push(`${indent}            }`);
      }
      lines.push(`${indent}            expression { params.TARGET_ENV == '${escapeGroovySingle(envRule)}' }`);
      lines.push(`${indent}        }`);
      lines.push(`${indent}    }`);
    } else if (branchRules.length === 1) {
      lines.push(`${indent}    when { branch '${escapeGroovySingle(branchRules[0])}' }`);
    } else if (branchRules.length > 1) {
      lines.push(`${indent}    when {`);
      lines.push(`${indent}        anyOf {`);
      for (const b of branchRules) {
        lines.push(`${indent}            branch '${escapeGroovySingle(b)}'`);
      }
      lines.push(`${indent}        }`);
      lines.push(`${indent}    }`);
    } else if (envRule) {
      lines.push(`${indent}    when { expression { params.TARGET_ENV == '${escapeGroovySingle(envRule)}' } }`);
    }

    const att = attachments.get(node.id);
    if (att?.dockerImage) {
      lines.push(`${indent}    agent {`);
      lines.push(`${indent}        docker { image '${escapeGroovySingle(att.dockerImage)}' }`);
      lines.push(`${indent}    }`);
    }

    const stageEnvItems = [
      ...(node.stageEnvironment ?? []),
      ...(att?.envVars ?? []),
    ].filter((e) => e.key.trim().length > 0);
    const credBindings: Array<{ envVar: string; credentialsId: string }> = [
      ...(att?.credentials ?? []),
    ];
    if (node.credentialsId?.trim()) {
      credBindings.push({
        envVar: node.credentialsVar?.trim() || 'DEPLOY_CREDS',
        credentialsId: node.credentialsId.trim(),
      });
    }
    if (stageEnvItems.length > 0 || credBindings.length > 0) {
      lines.push(`${indent}    environment {`);
      for (const env of stageEnvItems) {
        const cleanKey = env.key.trim().replace(/[^A-Za-z0-9_]/g, '_');
        lines.push(`${indent}        ${cleanKey} = '${escapeGroovySingle(env.value)}'`);
      }
      for (const cred of credBindings) {
        const cleanVar = cred.envVar.trim().replace(/[^A-Za-z0-9_]/g, '_') || 'DEPLOY_CREDS';
        lines.push(`${indent}        ${cleanVar} = credentials('${escapeGroovySingle(cred.credentialsId)}')`);
      }
      lines.push(`${indent}    }`);
    }

    if (node.type === 'stage_hub' && att && att.tasks.length >= 2) {
      if (asBool(node.config?.failFast, true)) {
        lines.push(`${indent}    failFast true`);
      }
      lines.push(`${indent}    parallel {`);
      for (const task of att.tasks) {
        const taskStageName = uniqueStageName(task.label, usedStageNames);
        lines.push(`${indent}        stage('${escapeGroovySingle(taskStageName)}') {`);
        lines.push(`${indent}            steps {`);
        if (task.onError === 'continue') {
          lines.push(
            `${indent}                catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {`
          );
          lines.push(...renderStageSteps(task, `${indent}                    `));
          lines.push(`${indent}                }`);
        } else {
          lines.push(...renderStageSteps(task, `${indent}                `));
        }
        lines.push(`${indent}            }`);
        lines.push(`${indent}        }`);
      }
      lines.push(`${indent}    }`);
      lines.push(`${indent}}`);
      return;
    }

    const stepNode = node.type === 'stage_hub' && att?.tasks.length === 1 ? att.tasks[0] : node;
    lines.push(`${indent}    steps {`);
    if (stepNode.onError === 'continue') {
      lines.push(`${indent}        catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE') {`);
      lines.push(...renderStageSteps(stepNode, `${indent}            `));
      lines.push(`${indent}        }`);
    } else {
      lines.push(...renderStageSteps(stepNode, `${indent}        `));
    }
    lines.push(`${indent}    }`);
    lines.push(`${indent}}`);
  };

  effectiveWaves.forEach((wave, waveIndex) => {
    if (wave.length === 1) {
      const node = wave[0];
      const stageName = uniqueStageName(node.label, usedStageNames);
      const att = attachments.get(node.id);
      if (node.type === 'stage_hub' && att && att.tasks.length >= 2) {
        stagesOrder.push(att.tasks.map((t) => t.label.trim() || 'Task'));
      } else {
        stagesOrder.push([stageName]);
      }
      renderSingleStage(node, stageName, '        ');
    } else if (wave.length > 1) {
      const parallelGroupName = uniqueStageName(`Parallel Group ${waveIndex + 1}`, usedStageNames);
      const branchNames: string[] = [];
      lines.push(`        stage('${escapeGroovySingle(parallelGroupName)}') {`);
      if (graph.settings.parallelFailFast) {
        lines.push('            failFast true');
      }
      lines.push('            parallel {');
      for (const node of wave) {
        const branchName = uniqueStageName(node.label, usedStageNames);
        branchNames.push(branchName);
        renderSingleStage(node, branchName, '                ');
      }
      stagesOrder.push(branchNames);
      lines.push('            }');
      lines.push('        }');
    }
  });

  lines.push('    }');

  // Post block
  if (postNodes.length > 0) {
    const grouped = new Map<string, PipelineNode[]>();
    for (const p of postNodes) {
      const cond = asStr(p.config?.condition, 'always');
      const allowedCond = cond === 'success' || cond === 'failure' ? cond : 'always';
      if (!grouped.has(allowedCond)) grouped.set(allowedCond, []);
      grouped.get(allowedCond)!.push(p);
    }

    lines.push('');
    lines.push('    post {');
    for (const [cond, nodes] of grouped.entries()) {
      lines.push(`        ${cond} {`);
      for (const p of nodes) {
        const msg = asStr(p.config?.message, '').trim();
        const cleanWs = asBool(p.config?.cleanWorkspace, false);
        if (msg) {
          lines.push(`            echo '${escapeGroovySingle(msg)}'`);
        }
        if (cleanWs) {
          lines.push('            cleanWs()');
        }
      }
      lines.push('        }');
    }
    lines.push('    }');
  }

  lines.push('}');
  const jenkinsfile = lines.join('\n') + '\n';

  const multibranchNodes = triggerNodes.filter((t) => t.type === 'trigger_multibranch');
  let jobConfigXml: string;

  if (multibranchNodes.length > 0) {
    const primaryMb = multibranchNodes[0];
    const repoUrl = asStr(primaryMb.config?.repoUrl, 'https://github.com/cheybuild/cheybuild.git').trim();
    const scriptPath = asStr(primaryMb.config?.scriptPath, 'Jenkinsfile').trim() || 'Jenkinsfile';
    const orphanedDays = Math.max(1, Math.floor(asNum(primaryMb.config?.orphanedDays, 7)));
    const allPatterns = new Set<string>();
    for (const t of triggerNodes) {
      if (t.type === 'trigger_multibranch') {
        const inc = asStr(t.config?.branchIncludes, '*').trim();
        for (const p of inc.split(/[\s,]+/).filter(Boolean)) allPatterns.add(p);
      } else if (t.type === 'trigger_git_poll') {
        const bp = asStr(t.config?.branchPattern, '').trim();
        for (const p of bp.split(/[\s,]+/).filter(Boolean)) allPatterns.add(p);
      }
    }
    const includesSpec =
      allPatterns.size === 0 || allPatterns.has('*') ? '*' : Array.from(allPatterns).join(' ');

    jobConfigXml = [
      "<?xml version='1.1' encoding='UTF-8'?>",
      '<org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject plugin="workflow-multibranch">',
      '  <actions/>',
      '  <description>Managed by CheyBuild Multibranch Studio</description>',
      '  <properties/>',
      '  <views>',
      '    <hudson.model.AllView>',
      '      <name>All</name>',
      '      <filterExecutors>false</filterExecutors>',
      '      <filterQueue>false</filterQueue>',
      '      <properties class="hudson.model.View$PropertyList"/>',
      '    </hudson.model.AllView>',
      '  </views>',
      '  <healthMetrics/>',
      '  <orphanedItemStrategy class="com.cloudbees.hudson.plugins.folder.computed.DefaultOrphanedItemStrategy" plugin="cloudbees-folder">',
      '    <pruneDeadBranches>true</pruneDeadBranches>',
      `    <daysToKeep>${orphanedDays}</daysToKeep>`,
      '    <numToKeep>-1</numToKeep>',
      '  </orphanedItemStrategy>',
      '  <triggers>',
      '    <com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger plugin="cloudbees-folder">',
      '      <spec>H/5 * * * *</spec>',
      '      <interval>300000</interval>',
      '    </com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger>',
      '  </triggers>',
      '  <disabled>false</disabled>',
      '  <sources class="jenkins.branch.MultiBranchProject$BranchSourceList" plugin="branch-api">',
      '    <data>',
      '      <jenkins.branch.BranchSource>',
      '        <source class="jenkins.plugins.git.GitSCMSource" plugin="git">',
      `          <id>${escapeXml(primaryMb.id)}</id>`,
      `          <remote>${escapeXml(repoUrl)}</remote>`,
      '          <traits>',
      '            <jenkins.plugins.git.traits.BranchDiscoveryTrait/>',
      '            <jenkins.scm.impl.trait.WildcardSCMHeadFilterTrait plugin="scm-api">',
      `              <includes>${escapeXml(includesSpec)}</includes>`,
      '              <excludes></excludes>',
      '            </jenkins.scm.impl.trait.WildcardSCMHeadFilterTrait>',
      '          </traits>',
      '        </source>',
      '      </jenkins.branch.BranchSource>',
      '    </data>',
      '  </sources>',
      '  <factory class="org.jenkinsci.plugins.workflow.multibranch.WorkflowBranchProjectFactory">',
      `    <scriptPath>${escapeXml(scriptPath)}</scriptPath>`,
      '  </factory>',
      '</org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject>',
    ].join('\n');
  } else {
    jobConfigXml = [
      "<?xml version='1.1' encoding='UTF-8'?>",
      '<flow-definition plugin="workflow-job">',
      '  <actions/>',
      '  <description>Managed by CheyBuild Studio (BaaS)</description>',
      '  <keepDependencies>false</keepDependencies>',
      '  <properties/>',
      '  <definition class="org.jenkinsci.plugins.workflow.cps.CpsFlowDefinition" plugin="workflow-cps">',
      `    <script>${escapeXml(jenkinsfile)}</script>`,
      '    <sandbox>true</sandbox>',
      '  </definition>',
      '  <triggers/>',
      '  <disabled>false</disabled>',
      '</flow-definition>',
    ].join('\n');
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  return {
    valid: !hasErrors,
    jenkinsfile,
    jobConfigXml,
    stagesOrder,
    diagnostics,
  };
}
