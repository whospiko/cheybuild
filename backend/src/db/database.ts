import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { PIPELINE_TEMPLATES } from '../catalog/templates.js';
import {
  JenkinsConfigRecord,
  PipelineGraph,
  PipelineRecord,
  PipelineRunRecord,
  RunStatus,
  RunTargetMode,
  StageRunState,
} from '../types/pipeline.js';

export interface StoredJenkinsConfig {
  url: string;
  username: string;
  token: string;
  defaultFolder?: string;
  updatedAt: string;
}

export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'pipeline'
  );
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 4) return '****';
  return `${secret.slice(0, 2)}${'*'.repeat(Math.min(12, secret.length - 4))}${secret.slice(-2)}`;
}

export class AppDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pipelines (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        jenkins_job_name TEXT NOT NULL,
        graph_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pipeline_runs (
        id TEXT PRIMARY KEY,
        pipeline_id TEXT NOT NULL,
        pipeline_name TEXT NOT NULL,
        target_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        jenkins_build_number INTEGER,
        jenkins_build_url TEXT,
        triggered_by TEXT NOT NULL,
        stages_json TEXT NOT NULL,
        logs TEXT NOT NULL DEFAULT '',
        jenkinsfile_snapshot TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        duration_ms INTEGER
      );

      CREATE TABLE IF NOT EXISTS jenkins_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        url TEXT NOT NULL,
        username TEXT NOT NULL,
        token TEXT NOT NULL,
        default_folder TEXT,
        updated_at TEXT NOT NULL
      );
    `);
  }

  seedStarterPipelineIfEmpty(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM pipelines').get() as
      | { cnt: number }
      | undefined;
    if ((countRow?.cnt ?? 0) > 0) return;

    const starter = PIPELINE_TEMPLATES[0];
    this.createPipeline({
      name: 'My First Jenkins Pipeline',
      description: starter.description,
      graph: starter.graph,
      jenkinsJobName: 'my-first-jenkins-pipeline',
    });
  }

  listPipelines(): PipelineRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM pipelines ORDER BY updated_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapPipelineRow(r));
  }

  getPipeline(id: string): PipelineRecord | null {
    const row = this.db.prepare('SELECT * FROM pipelines WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapPipelineRow(row) : null;
  }

  createPipeline(input: {
    name: string;
    description?: string;
    graph: PipelineGraph;
    jenkinsJobName?: string;
  }): PipelineRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const slug = slugify(input.name);
    const jenkinsJobName = input.jenkinsJobName?.trim() || slug;
    const description = input.description ?? '';

    this.db
      .prepare(
        `INSERT INTO pipelines (id, name, slug, description, jenkins_job_name, graph_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name.trim(),
        slug,
        description,
        jenkinsJobName,
        JSON.stringify(input.graph),
        now,
        now
      );

    return this.getPipeline(id)!;
  }

  updatePipeline(
    id: string,
    patch: {
      name?: string;
      description?: string;
      graph?: PipelineGraph;
      jenkinsJobName?: string;
    }
  ): PipelineRecord | null {
    const existing = this.getPipeline(id);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextSlug = patch.name !== undefined ? slugify(nextName) : existing.slug;
    const nextDesc = patch.description !== undefined ? patch.description : existing.description;
    const nextJobName =
      patch.jenkinsJobName !== undefined ? patch.jenkinsJobName.trim() : existing.jenkinsJobName;
    const nextGraph = patch.graph !== undefined ? patch.graph : existing.graph;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE pipelines
         SET name = ?, slug = ?, description = ?, jenkins_job_name = ?, graph_json = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextName, nextSlug, nextDesc, nextJobName, JSON.stringify(nextGraph), now, id);

    return this.getPipeline(id);
  }

  deletePipeline(id: string): boolean {
    this.db.prepare('DELETE FROM pipeline_runs WHERE pipeline_id = ?').run(id);
    const res = this.db.prepare('DELETE FROM pipelines WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  createRun(input: {
    pipelineId: string;
    pipelineName: string;
    targetMode: RunTargetMode;
    triggeredBy: string;
    stages: StageRunState[];
    jenkinsfileSnapshot: string;
  }): PipelineRunRecord {
    const id = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO pipeline_runs
         (id, pipeline_id, pipeline_name, target_mode, status, triggered_by, stages_json, logs, jenkinsfile_snapshot, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.pipelineId,
        input.pipelineName,
        input.targetMode,
        'running',
        input.triggeredBy,
        JSON.stringify(input.stages),
        '',
        input.jenkinsfileSnapshot,
        startedAt
      );

    return this.getRun(id)!;
  }

  updateRun(
    id: string,
    patch: {
      status?: RunStatus;
      stages?: StageRunState[];
      logs?: string;
      jenkinsBuildNumber?: number;
      jenkinsBuildUrl?: string;
      finishedAt?: string;
      durationMs?: number;
    }
  ): PipelineRunRecord | null {
    const existing = this.getRun(id);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE pipeline_runs
         SET status = ?,
             stages_json = ?,
             logs = ?,
             jenkins_build_number = ?,
             jenkins_build_url = ?,
             finished_at = ?,
             duration_ms = ?
         WHERE id = ?`
      )
      .run(
        patch.status ?? existing.status,
        JSON.stringify(patch.stages ?? existing.stages),
        patch.logs ?? existing.logs,
        patch.jenkinsBuildNumber ?? existing.jenkinsBuildNumber ?? null,
        patch.jenkinsBuildUrl ?? existing.jenkinsBuildUrl ?? null,
        patch.finishedAt ?? existing.finishedAt ?? null,
        patch.durationMs ?? existing.durationMs ?? null,
        id
      );

    return this.getRun(id);
  }

  getRun(id: string): PipelineRunRecord | null {
    const row = this.db.prepare('SELECT * FROM pipeline_runs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRunRow(row) : null;
  }

  listRunsForPipeline(pipelineId: string, limit = 25): PipelineRunRecord[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM pipeline_runs WHERE pipeline_id = ? ORDER BY started_at DESC LIMIT ?'
      )
      .all(pipelineId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRunRow(r));
  }

  listRecentRuns(limit = 25): PipelineRunRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM pipeline_runs ORDER BY started_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRunRow(r));
  }

  getStoredJenkinsConfig(): StoredJenkinsConfig | null {
    const row = this.db.prepare('SELECT * FROM jenkins_config WHERE id = 1').get() as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return {
      url: String(row.url),
      username: String(row.username),
      token: String(row.token),
      defaultFolder: row.default_folder ? String(row.default_folder) : undefined,
      updatedAt: String(row.updated_at),
    };
  }

  getPublicJenkinsConfig(): JenkinsConfigRecord | null {
    const stored = this.getStoredJenkinsConfig();
    if (!stored) return null;
    return {
      url: stored.url,
      username: stored.username,
      hasToken: Boolean(stored.token),
      maskedToken: maskSecret(stored.token),
      defaultFolder: stored.defaultFolder,
      updatedAt: stored.updatedAt,
    };
  }

  saveJenkinsConfig(input: {
    url: string;
    username: string;
    token: string;
    defaultFolder?: string;
  }): JenkinsConfigRecord {
    const now = new Date().toISOString();
    const cleanUrl = input.url.replace(/\/+$/, '');
    this.db
      .prepare(
        `INSERT INTO jenkins_config (id, url, username, token, default_folder, updated_at)
         VALUES (1, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           url = excluded.url,
           username = excluded.username,
           token = excluded.token,
           default_folder = excluded.default_folder,
           updated_at = excluded.updated_at`
      )
      .run(cleanUrl, input.username, input.token, input.defaultFolder ?? null, now);

    return this.getPublicJenkinsConfig()!;
  }

  seedJenkinsConfigFromEnvIfUnset(env: {
    url?: string;
    username?: string;
    token?: string;
  }): void {
    if (this.getStoredJenkinsConfig()) return;
    if (env.url && env.username && env.token) {
      this.saveJenkinsConfig({
        url: env.url,
        username: env.username,
        token: env.token,
      });
    }
  }

  close(): void {
    this.db.close();
  }

  private mapPipelineRow(row: Record<string, unknown>): PipelineRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      description: String(row.description ?? ''),
      jenkinsJobName: String(row.jenkins_job_name),
      graph: JSON.parse(String(row.graph_json)) as PipelineGraph,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapRunRow(row: Record<string, unknown>): PipelineRunRecord {
    return {
      id: String(row.id),
      pipelineId: String(row.pipeline_id),
      pipelineName: String(row.pipeline_name),
      targetMode: String(row.target_mode) as RunTargetMode,
      status: String(row.status) as RunStatus,
      jenkinsBuildNumber:
        row.jenkins_build_number !== null && row.jenkins_build_number !== undefined
          ? Number(row.jenkins_build_number)
          : undefined,
      jenkinsBuildUrl: row.jenkins_build_url ? String(row.jenkins_build_url) : undefined,
      triggeredBy: String(row.triggered_by),
      stages: JSON.parse(String(row.stages_json)) as StageRunState[],
      logs: String(row.logs ?? ''),
      jenkinsfileSnapshot: String(row.jenkinsfile_snapshot ?? ''),
      startedAt: String(row.started_at),
      finishedAt: row.finished_at ? String(row.finished_at) : undefined,
      durationMs:
        row.duration_ms !== null && row.duration_ms !== undefined
          ? Number(row.duration_ms)
          : undefined,
    };
  }
}
