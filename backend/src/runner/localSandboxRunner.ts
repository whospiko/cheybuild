import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { computeEffectiveStageBranches } from '../compiler/jenkinsfileCompiler.js';
import { PipelineGraph, PipelineNode, StageRunState } from '../types/pipeline.js';

const TRIGGER_TYPES = new Set([
  'trigger_manual',
  'trigger_git_poll',
  'trigger_cron',
  'trigger_multibranch',
]);
const POST_TYPES = new Set(['post_action']);

export interface SandboxExecutionCallbacks {
  onLog: (chunk: string) => void;
  onStagesUpdate: (stages: StageRunState[]) => void;
}

/**
 * Resolves a visual block's shell command for local sandbox execution, or returns
 * a simulated step description for Jenkins-only steps (like approval gates).
 */
function resolveSandboxAction(
  node: PipelineNode,
  dryRun: boolean
): { kind: 'shell'; cmd: string; cwd?: string } | { kind: 'simulated'; summary: string } {
  const cfg = node.config ?? {};
  const str = (k: string, fb = '') => (typeof cfg[k] === 'string' ? (cfg[k] as string) : fb);

  if (dryRun) {
    return { kind: 'simulated', summary: `[dry-run] Validated block "${node.label}" (${node.type})` };
  }

  switch (node.type) {
    case 'run_command':
      return {
        kind: 'shell',
        cmd: str('command', 'echo "Hello from sandbox"'),
        cwd: str('workingDir', '.'),
      };
    case 'install_deps': {
      const eco = str('ecosystem', 'node-npm');
      return {
        kind: 'simulated',
        summary: `Prepared dependency step for ${eco} (use real Jenkins Core or Docker workspace for full repo install)`,
      };
    }
    case 'git_checkout':
      return {
        kind: 'simulated',
        summary: `Git checkout configured for ${str('repoUrl')} (branch: ${str('branch', 'main')})`,
      };
    case 'lint_code':
      return {
        kind: 'simulated',
        summary: `Lint preset "${str('tool', 'npm-lint')}" verified`,
      };
    case 'run_tests':
      if (str('framework') === 'custom' && str('customCommand')) {
        return { kind: 'shell', cmd: str('customCommand') };
      }
      return {
        kind: 'simulated',
        summary: `Test runner "${str('framework', 'npm-test')}" simulated cleanly`,
      };
    case 'security_scan':
      return {
        kind: 'simulated',
        summary: `Security scanner "${str('scanner', 'npm-audit')}" configured`,
      };
    case 'build_docker':
      return {
        kind: 'simulated',
        summary: `Docker build configured for ${str('imageName', 'my-app')}:${str('tag', 'latest')}`,
      };
    case 'approval_gate':
      return {
        kind: 'simulated',
        summary: `Approval gate "${str('message', 'Approve?')}" auto-approved in sandbox mode`,
      };
    case 'archive_artifacts':
      return {
        kind: 'simulated',
        summary: `Artifact archiving pattern "${str('pattern', 'dist/**')}" verified`,
      };
    case 'notify_webhook':
      return {
        kind: 'simulated',
        summary: `Notification: ${str('message', 'Pipeline finished!')}`,
      };
    default:
      return { kind: 'simulated', summary: `Executed "${node.label}"` };
  }
}

function runShellCommand(
  cmd: string,
  cwd: string,
  env: Record<string, string>,
  signal: AbortSignal,
  onOutput: (text: string) => void
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', cmd], {
      cwd,
      env: { ...process.env, ...env },
      signal,
    });

    child.stdout.on('data', (d: Buffer) => onOutput(d.toString()));
    child.stderr.on('data', (d: Buffer) => onOutput(d.toString()));

    child.on('error', (err) => {
      if ((err as NodeJS.ErrnoException).name === 'AbortError') {
        resolve(130);
      } else {
        reject(err);
      }
    });

    child.on('close', (code) => {
      resolve(code ?? 0);
    });
  });
}

function matchesBranchPattern(actualBranch: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return true;
  const escaped = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(actualBranch);
}

/**
 * Executes a compiled visual pipeline graph locally in an isolated temporary
 * workspace so beginners can test pipelines instantly even before connecting Jenkins Core.
 */
export async function executeLocalSandbox(
  runId: string,
  graph: PipelineGraph,
  stagesOrder: string[][],
  dryRun: boolean,
  signal: AbortSignal,
  callbacks: SandboxExecutionCallbacks,
  runContext?: { branch?: string; targetEnv?: string }
): Promise<{ status: 'success' | 'failed' | 'aborted'; stages: StageRunState[] }> {
  const workspaceDir = path.join(os.tmpdir(), 'jdd-sandbox', runId);
  await fs.mkdir(workspaceDir, { recursive: true });

  const stageNodes = graph.nodes.filter((n) => !TRIGGER_TYPES.has(n.type) && !POST_TYPES.has(n.type));
  const postNodes = graph.nodes.filter((n) => POST_TYPES.has(n.type));
  const effectiveBranchesMap = computeEffectiveStageBranches(graph.nodes, graph.edges);

  // Build ordered waves matching stagesOrder
  const nodeQueue = [...stageNodes];
  const nodeByName = new Map<string, PipelineNode>();
  for (const n of nodeQueue) {
    nodeByName.set(n.label.trim() || 'Stage', n);
  }

  const stageStates: StageRunState[] = stagesOrder.flat().map((name, idx) => {
    const matchedNode = stageNodes.find((n) => (n.label.trim() || 'Stage') === name);
    return {
      id: `stage-${idx + 1}`,
      nodeId: matchedNode?.id,
      name,
      status: 'pending',
      logs: '',
    };
  });

  const stateByNodeId = new Map<string, StageRunState>();
  for (const s of stageStates) {
    if (s.nodeId) stateByNodeId.set(s.nodeId, s);
  }
  const stateByName = new Map(stageStates.map((s) => [s.name, s]));
  callbacks.onStagesUpdate([...stageStates]);

  const activeBranch = runContext?.branch?.trim() || 'main';
  const activeTargetEnv =
    runContext?.targetEnv?.trim() || graph.settings.deploymentEnvironments?.[0]?.trim() || '';

  const envMap: Record<string, string> = {};
  for (const e of graph.settings.environment ?? []) {
    if (e.key.trim()) envMap[e.key.trim()] = e.value;
  }
  envMap.WORKSPACE = workspaceDir;
  envMap.BUILD_NUMBER = '1';
  envMap.BRANCH_NAME = activeBranch;
  if (activeTargetEnv) envMap.TARGET_ENV = activeTargetEnv;

  callbacks.onLog(
    `[CheyBuild Sandbox] Workspace: ${workspaceDir}\n` +
      `[CheyBuild Sandbox] Agent: ${graph.settings.agent.type}` +
      (graph.settings.agent.dockerImage ? ` (${graph.settings.agent.dockerImage})` : '') +
      ` · Branch: ${activeBranch}` +
      (activeTargetEnv ? ` · TARGET_ENV: ${activeTargetEnv}` : '') +
      `\n\n`
  );

  let pipelineFailed = false;
  let aborted = false;

  // Compute topological waves directly from graph
  const stageIds = new Set(stageNodes.map((n) => n.id));
  const inDegree = new Map<string, number>(stageNodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(stageNodes.map((n) => [n.id, []]));
  for (const edge of graph.edges) {
    if (stageIds.has(edge.source) && stageIds.has(edge.target) && edge.source !== edge.target) {
      adj.get(edge.source)!.push(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  let wave = stageNodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);

  let stateIdx = 0;

  try {
    while (wave.length > 0) {
      if (signal.aborted) {
        aborted = true;
        break;
      }

      const currentWave = wave;
      const nextIds: string[] = [];
      for (const n of currentWave) {
        for (const t of adj.get(n.id) ?? []) {
          const deg = (inDegree.get(t) ?? 0) - 1;
          inDegree.set(t, deg);
          if (deg === 0) nextIds.push(t);
        }
      }

      if (currentWave.length > 1) {
        callbacks.onLog(
          `==> Entering parallel stage group (${currentWave.length} branches` +
            (graph.settings.parallelFailFast ? ', failFast: true' : '') +
            ')\n'
        );
      }

      const waveAbort = new AbortController();
      const onOuterAbort = () => waveAbort.abort();
      signal.addEventListener('abort', onOuterAbort, { once: true });

      try {
        await Promise.all(
          currentWave.map(async (node) => {
            const state =
              stateByNodeId.get(node.id) ??
              stateByName.get(node.label.trim()) ??
              stageStates[stateIdx++];
            if (!state) return;

            if (pipelineFailed || signal.aborted || waveAbort.signal.aborted) {
              state.status = 'skipped';
              callbacks.onStagesUpdate([...stageStates]);
              return;
            }

            if (node.disabled) {
              state.status = 'skipped';
              const skipMsg = `[Skipped] "${state.name}" is disabled in Studio.\n`;
              state.logs = skipMsg;
              callbacks.onLog(`\n--- Stage: ${state.name} ---\n${skipMsg}`);
              callbacks.onStagesUpdate([...stageStates]);
              return;
            }

            const effectiveBranches = effectiveBranchesMap.get(node.id) ?? [];
            if (
              effectiveBranches.length > 0 &&
              !effectiveBranches.some((pattern) => matchesBranchPattern(activeBranch, pattern))
            ) {
              state.status = 'skipped';
              const skipMsg = `[Skipped] "${state.name}" requires branch [${effectiveBranches.join(', ')}] (current: '${activeBranch}').\n`;
              state.logs = skipMsg;
              callbacks.onLog(`\n--- Stage: ${state.name} ---\n${skipMsg}`);
              callbacks.onStagesUpdate([...stageStates]);
              return;
            }

            if (node.whenEnv?.trim() && activeTargetEnv !== node.whenEnv.trim()) {
              state.status = 'skipped';
              const skipMsg = `[Skipped] "${state.name}" requires TARGET_ENV == '${node.whenEnv}' (current: '${activeTargetEnv || 'unset'}').\n`;
              state.logs = skipMsg;
              callbacks.onLog(`\n--- Stage: ${state.name} ---\n${skipMsg}`);
              callbacks.onStagesUpdate([...stageStates]);
              return;
            }

            const appendStageLog = (text: string) => {
              state.logs = (state.logs ?? '') + text;
              callbacks.onLog(text);
            };

            const stageEnv: Record<string, string> = { ...envMap };
            for (const item of node.stageEnvironment ?? []) {
              if (item.key.trim()) {
                stageEnv[item.key.trim()] = item.value;
              }
            }
            if (node.credentialsId?.trim()) {
              const credVar =
                (node.credentialsVar?.trim() || 'DEPLOY_CREDS').replace(/[^A-Za-z0-9_]/g, '_') ||
                'DEPLOY_CREDS';
              stageEnv[credVar] = `***sandbox-credential(${node.credentialsId.trim()})***`;
            }

            state.status = 'running';
            state.startedAt = new Date().toISOString();
            callbacks.onStagesUpdate([...stageStates]);
            callbacks.onLog(`\n--- Stage: ${state.name} ---\n`);
            if (node.credentialsId?.trim()) {
              appendStageLog(
                `[credentials] Bound '${node.credentialsId.trim()}' to ${node.credentialsVar?.trim() || 'DEPLOY_CREDS'} (masked)\n`
              );
            }

            const startMs = Date.now();
            const action = resolveSandboxAction(node, dryRun);

            if (action.kind === 'simulated') {
              await new Promise((r) => setTimeout(r, 250));
              if (waveAbort.signal.aborted && !signal.aborted) {
                state.status = 'skipped';
                appendStageLog('\n[FAIL-FAST] Aborted because a sibling parallel branch failed.\n');
              } else {
                appendStageLog(`${action.summary}\n`);
                state.status = 'success';
              }
            } else {
              const targetCwd =
                action.cwd && action.cwd !== '.'
                  ? path.resolve(workspaceDir, action.cwd)
                  : workspaceDir;
              await fs.mkdir(targetCwd, { recursive: true });
              appendStageLog(`+ ${action.cmd}\n`);
              const exitCode = await runShellCommand(
                action.cmd,
                targetCwd,
                stageEnv,
                waveAbort.signal,
                (out) => appendStageLog(out)
              );
              if (signal.aborted) {
                aborted = true;
                state.status = 'failed';
              } else if (waveAbort.signal.aborted) {
                state.status = 'skipped';
                appendStageLog('\n[FAIL-FAST] Aborted because a sibling parallel branch failed.\n');
              } else if (exitCode !== 0) {
                state.status = 'failed';
                if (node.onError === 'continue') {
                  appendStageLog(
                    `\n[WARN] Stage "${state.name}" exited with code ${exitCode} (continuing due to On Error = Continue)\n`
                  );
                } else {
                  pipelineFailed = true;
                  appendStageLog(`\n[ERROR] Stage "${state.name}" exited with code ${exitCode}\n`);
                  if (currentWave.length > 1 && graph.settings.parallelFailFast) {
                    callbacks.onLog(
                      `\n[FAIL-FAST] Branch "${state.name}" failed — aborting remaining parallel branches\n`
                    );
                    waveAbort.abort();
                  }
                }
              } else {
                state.status = 'success';
              }
            }

            state.finishedAt = new Date().toISOString();
            state.durationMs = Date.now() - startMs;
            callbacks.onStagesUpdate([...stageStates]);
          })
        );
      } finally {
        signal.removeEventListener('abort', onOuterAbort);
      }

      if (pipelineFailed || aborted) {
        // Mark remaining stages skipped
        for (const s of stageStates) {
          if (s.status === 'pending') s.status = 'skipped';
        }
        callbacks.onStagesUpdate([...stageStates]);
        break;
      }

      wave = nextIds
        .map((id) => stageNodes.find((n) => n.id === id)!)
        .filter(Boolean)
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    }

    // Run post actions
    if (postNodes.length > 0 && !aborted) {
      callbacks.onLog('\n--- Post Actions ---\n');
      for (const p of postNodes) {
        const cond = String(p.config?.condition ?? 'always');
        const shouldRun =
          cond === 'always' ||
          (cond === 'success' && !pipelineFailed) ||
          (cond === 'failure' && pipelineFailed);
        if (!shouldRun) continue;

        const msg = String(p.config?.message ?? '').trim();
        if (msg) callbacks.onLog(`[post:${cond}] ${msg}\n`);
        if (p.config?.cleanWorkspace) {
          callbacks.onLog(`[post:${cond}] Cleaning sandbox workspace...\n`);
        }
      }
    }
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const finalStatus = aborted ? 'aborted' : pipelineFailed ? 'failed' : 'success';
  callbacks.onLog(`\n=== Finished: ${finalStatus.toUpperCase()} ===\n`);
  return { status: finalStatus, stages: stageStates };
}
