import { EventEmitter } from 'node:events';
import { compilePipelineGraph } from '../compiler/jenkinsfileCompiler.js';
import { AppDatabase } from '../db/database.js';
import { JenkinsCoreClient } from '../jenkins/jenkinsClient.js';
import { PipelineRecord, PipelineRunRecord, RunTargetMode, StageRunState } from '../types/pipeline.js';
import { executeLocalSandbox } from '../runner/localSandboxRunner.js';

export type RunStreamEvent =
  | { type: 'snapshot'; run: PipelineRunRecord }
  | { type: 'log'; chunk: string }
  | { type: 'stages'; stages: StageRunState[] }
  | { type: 'complete'; run: PipelineRunRecord };

/**
 * Coordinates pipeline executions across Local Sandbox mode and real Jenkins Core mode,
 * broadcasting real-time SSE updates to connected studio clients.
 */
export class RunManager {
  private emitters = new Map<string, EventEmitter>();
  private abortControllers = new Map<string, AbortController>();

  constructor(private readonly db: AppDatabase) {}

  subscribe(runId: string, listener: (ev: RunStreamEvent) => void): () => void {
    let emitter = this.emitters.get(runId);
    if (!emitter) {
      emitter = new EventEmitter();
      this.emitters.set(runId, emitter);
    }
    emitter.on('event', listener);

    const current = this.db.getRun(runId);
    if (current) {
      listener({ type: 'snapshot', run: current });
      if (current.status !== 'running' && current.status !== 'queued') {
        listener({ type: 'complete', run: current });
      }
    }

    return () => {
      emitter?.off('event', listener);
      if (emitter && emitter.listenerCount('event') === 0) {
        this.emitters.delete(runId);
      }
    };
  }

  private publish(runId: string, event: RunStreamEvent): void {
    this.emitters.get(runId)?.emit('event', event);
  }

  async startRun(
    pipeline: PipelineRecord,
    options: {
      targetMode: RunTargetMode;
      triggeredBy: string;
      dryRun: boolean;
      branch?: string;
      targetEnv?: string;
    }
  ): Promise<PipelineRunRecord> {
    const compiled = compilePipelineGraph(pipeline.graph);
    if (!compiled.valid) {
      const firstErr = compiled.diagnostics.find((d) => d.severity === 'error');
      throw new Error(firstErr?.message ?? 'Pipeline has validation errors and cannot run.');
    }

    const initialStages: StageRunState[] = compiled.stagesOrder.flat().map((name, idx) => ({
      id: `stage-${idx + 1}`,
      name,
      status: 'pending',
    }));

    const run = this.db.createRun({
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      targetMode: options.targetMode,
      triggeredBy: options.triggeredBy,
      stages: initialStages,
      jenkinsfileSnapshot: compiled.jenkinsfile,
    });

    const controller = new AbortController();
    this.abortControllers.set(run.id, controller);

    // Fire and stream asynchronously
    if (options.targetMode === 'jenkins') {
      void this.runOnJenkinsCore(run, pipeline, compiled.jobConfigXml, controller.signal);
    } else {
      void this.runInLocalSandbox(
        run,
        pipeline,
        compiled.stagesOrder,
        options.dryRun,
        controller.signal,
        { branch: options.branch, targetEnv: options.targetEnv }
      );
    }

    return run;
  }

  /**
   * Executes a single block in isolation (n8n-style "Execute / Test Step").
   */
  async startSingleNodeTest(pipeline: PipelineRecord, nodeId: string): Promise<PipelineRunRecord> {
    const targetNode = pipeline.graph.nodes.find((n) => n.id === nodeId);
    if (!targetNode) {
      throw new Error(`Block "${nodeId}" not found in pipeline.`);
    }

    const isolatedPipeline: PipelineRecord = {
      ...pipeline,
      graph: {
        version: '1.0',
        settings: pipeline.graph.settings,
        nodes: [{ ...targetNode, disabled: false }],
        edges: [],
      },
    };

    if (targetNode.type.startsWith('trigger_') || targetNode.type === 'post_action') {
      const stageName = targetNode.label.trim() || 'Step';
      const now = new Date().toISOString();
      const logLine = `[Step Test] "${stageName}" (${targetNode.type}) validated successfully.\n`;
      const run = this.db.createRun({
        pipelineId: pipeline.id,
        pipelineName: `${pipeline.name} · Step: ${stageName}`,
        targetMode: 'sandbox',
        triggeredBy: 'node-test',
        stages: [
          {
            id: 'stage-1',
            nodeId: targetNode.id,
            name: stageName,
            status: 'success',
            startedAt: now,
            finishedAt: now,
            durationMs: 1,
            logs: logLine,
          },
        ],
        jenkinsfileSnapshot: compilePipelineGraph(pipeline.graph).jenkinsfile,
      });
      return this.db.updateRun(run.id, {
        status: 'success',
        logs: logLine,
        finishedAt: now,
        durationMs: 1,
      })!;
    }

    const compiled = compilePipelineGraph(isolatedPipeline.graph);
    if (!compiled.valid) {
      const firstErr = compiled.diagnostics.find((d) => d.severity === 'error');
      throw new Error(firstErr?.message ?? 'Block has validation errors and cannot run.');
    }

    const stageName = targetNode.label.trim() || 'Stage';
    const run = this.db.createRun({
      pipelineId: pipeline.id,
      pipelineName: `${pipeline.name} · Step: ${stageName}`,
      targetMode: 'sandbox',
      triggeredBy: 'node-test',
      stages: [
        {
          id: 'stage-1',
          nodeId: targetNode.id,
          name: stageName,
          status: 'pending',
        },
      ],
      jenkinsfileSnapshot: compiled.jenkinsfile,
    });

    const controller = new AbortController();
    this.abortControllers.set(run.id, controller);
    void this.runInLocalSandbox(
      run,
      isolatedPipeline,
      compiled.stagesOrder,
      false,
      controller.signal,
      { branch: targetNode.whenBranch, targetEnv: targetNode.whenEnv }
    );

    return run;
  }

  async abortRun(runId: string): Promise<PipelineRunRecord | null> {
    const run = this.db.getRun(runId);
    if (!run) return null;

    this.abortControllers.get(runId)?.abort();

    if (run.targetMode === 'jenkins' && run.jenkinsBuildNumber) {
      const cfg = this.db.getStoredJenkinsConfig();
      const pipeline = this.db.getPipeline(run.pipelineId);
      if (cfg && pipeline) {
        const client = new JenkinsCoreClient(cfg);
        await client.abortBuild(pipeline.jenkinsJobName, run.jenkinsBuildNumber).catch(() => undefined);
      }
    }

    const finishedAt = new Date().toISOString();
    const updated = this.db.updateRun(runId, {
      status: 'aborted',
      finishedAt,
      durationMs: Date.now() - new Date(run.startedAt).getTime(),
    });
    if (updated) {
      this.publish(runId, { type: 'complete', run: updated });
    }
    return updated;
  }

  private async runInLocalSandbox(
    run: PipelineRunRecord,
    pipeline: PipelineRecord,
    stagesOrder: string[][],
    dryRun: boolean,
    signal: AbortSignal,
    runContext?: { branch?: string; targetEnv?: string }
  ): Promise<void> {
    let logs = '';
    const startMs = Date.now();

    try {
      const result = await executeLocalSandbox(
        run.id,
        pipeline.graph,
        stagesOrder,
        dryRun,
        signal,
        {
          onLog: (chunk) => {
            logs += chunk;
            this.db.updateRun(run.id, { logs });
            this.publish(run.id, { type: 'log', chunk });
          },
          onStagesUpdate: (stages) => {
            this.db.updateRun(run.id, { stages });
            this.publish(run.id, { type: 'stages', stages });
          },
        },
        runContext
      );

      const finalRun = this.db.updateRun(run.id, {
        status: result.status,
        stages: result.stages,
        logs,
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startMs,
      });

      if (finalRun) {
        this.publish(run.id, { type: 'complete', run: finalRun });
      }
    } catch (err) {
      const msg = `\n[INTERNAL ERROR] ${err instanceof Error ? err.message : String(err)}\n`;
      logs += msg;
      this.publish(run.id, { type: 'log', chunk: msg });
      const failedRun = this.db.updateRun(run.id, {
        status: 'failed',
        logs,
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startMs,
      });
      if (failedRun) {
        this.publish(run.id, { type: 'complete', run: failedRun });
      }
    } finally {
      this.abortControllers.delete(run.id);
    }
  }

  private async runOnJenkinsCore(
    run: PipelineRunRecord,
    pipeline: PipelineRecord,
    jobConfigXml: string,
    signal: AbortSignal
  ): Promise<void> {
    const startMs = Date.now();
    let logs = '';

    const appendLog = (chunk: string) => {
      logs += chunk;
      this.db.updateRun(run.id, { logs });
      this.publish(run.id, { type: 'log', chunk });
    };

    try {
      const cfg = this.db.getStoredJenkinsConfig();
      if (!cfg) {
        throw new Error(
          'Jenkins Core is not configured yet. Open "Jenkins Core Settings" or run in Sandbox mode.'
        );
      }

      const client = new JenkinsCoreClient(cfg);
      appendLog(`[Jenkins Core] Syncing WorkflowJob "${pipeline.jenkinsJobName}" to ${cfg.url}...\n`);
      const syncRes = await client.upsertPipelineJob(pipeline.jenkinsJobName, jobConfigXml);
      appendLog(`[Jenkins Core] Job ${syncRes.action}: ${syncRes.jobUrl}\n`);

      appendLog(`[Jenkins Core] Triggering build...\n`);
      const { buildNumber, buildUrl } = await client.triggerBuild(pipeline.jenkinsJobName);
      appendLog(`[Jenkins Core] Build #${buildNumber} started: ${buildUrl}\n\n`);

      this.db.updateRun(run.id, {
        jenkinsBuildNumber: buildNumber,
        jenkinsBuildUrl: buildUrl,
      });

      let logOffset = 0;
      let done = false;

      while (!done && !signal.aborted) {
        const progress = await client.getBuildProgress(
          pipeline.jenkinsJobName,
          buildNumber,
          logOffset
        );

        if (progress.logDelta) {
          appendLog(progress.logDelta);
        }
        logOffset = progress.nextLogStart;

        if (progress.stages.length > 0) {
          const mappedStages: StageRunState[] = progress.stages.map((s) => ({
            id: s.id,
            name: s.name,
            status: mapJenkinsStageStatus(s.status),
            durationMs: s.durationMillis,
          }));
          this.db.updateRun(run.id, { stages: mappedStages });
          this.publish(run.id, { type: 'stages', stages: mappedStages });
        }

        if (!progress.building && !progress.hasMoreLogs) {
          done = true;
          const finalStatus =
            progress.result === 'SUCCESS'
              ? 'success'
              : progress.result === 'ABORTED'
                ? 'aborted'
                : 'failed';
          const finalRun = this.db.updateRun(run.id, {
            status: finalStatus,
            finishedAt: new Date().toISOString(),
            durationMs: progress.durationMs || Date.now() - startMs,
          });
          if (finalRun) {
            this.publish(run.id, { type: 'complete', run: finalRun });
          }
          break;
        }

        await new Promise((r) => setTimeout(r, 1000));
      }
    } catch (err) {
      const errMsg = `\n[Jenkins Core Error] ${err instanceof Error ? err.message : String(err)}\n`;
      appendLog(errMsg);
      const failedRun = this.db.updateRun(run.id, {
        status: signal.aborted ? 'aborted' : 'failed',
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startMs,
      });
      if (failedRun) {
        this.publish(run.id, { type: 'complete', run: failedRun });
      }
    } finally {
      this.abortControllers.delete(run.id);
    }
  }
}

function mapJenkinsStageStatus(status: string): StageRunState['status'] {
  switch (status.toUpperCase()) {
    case 'SUCCESS':
      return 'success';
    case 'IN_PROGRESS':
      return 'running';
    case 'FAILED':
      return 'failed';
    case 'NOT_EXECUTED':
    case 'ABORTED':
      return 'skipped';
    default:
      return 'pending';
  }
}
