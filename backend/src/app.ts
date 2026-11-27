import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import { BLOCK_CATALOG } from './catalog/blocks.js';
import { PIPELINE_TEMPLATES } from './catalog/templates.js';
import { compilePipelineGraph } from './compiler/jenkinsfileCompiler.js';
import { parseJenkinsfileToGraph } from './compiler/jenkinsfileParser.js';
import { AppDatabase } from './db/database.js';
import { JenkinsCoreClient } from './jenkins/jenkinsClient.js';
import { buildOpenApiSpec } from './openapi.js';
import { RunManager, RunStreamEvent } from './services/runManager.js';
import {
  CreatePipelineInputSchema,
  JenkinsConfigInputSchema,
  PipelineGraphSchema,
  TriggerRunInputSchema,
  UpdatePipelineInputSchema,
} from './types/pipeline.js';

export interface AppConfig {
  databasePath: string;
  corsOrigin?: string;
  apiKey?: string;
  jenkinsEnv?: {
    url?: string;
    username?: string;
    token?: string;
  };
  seedStarter?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  db: AppDatabase;
  runManager: RunManager;
}

const CATEGORY_META = [
  { id: 'trigger', label: '1. Triggers', description: 'When should the pipeline start?' },
  { id: 'source', label: '2. Source Code', description: 'Where is your code stored?' },
  { id: 'build', label: '3. Build & Setup', description: 'Install packages & compile apps' },
  { id: 'test', label: '4. Test & Security', description: 'Verify quality automatically' },
  { id: 'deploy', label: '5. Outputs & Deploy', description: 'Save artifacts and ship' },
  { id: 'notify', label: '6. Notifications', description: 'Alert your team' },
  { id: 'control', label: '7. Flow & Cleanup', description: 'Approvals and post actions' },
];

export async function buildApp(config: AppConfig): Promise<BuiltApp> {
  const db = new AppDatabase(config.databasePath);
  if (config.jenkinsEnv) {
    db.seedJenkinsConfigFromEnvIfUnset(config.jenkinsEnv);
  }
  if (config.seedStarter !== false) {
    db.seedStarterPipelineIfEmpty();
  }

  const runManager = new RunManager(db);
  const app = Fastify({ logger: false });

  const allowedOrigins = config.corsOrigin
    ? config.corsOrigin.split(',').map((s) => s.trim())
    : true;

  await app.register(cors, {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  // Optional BaaS API Key guard
  if (config.apiKey && config.apiKey.trim().length > 0) {
    const expected = config.apiKey.trim();
    app.addHook('onRequest', async (request, reply) => {
      if (
        request.url === '/api/health' ||
        request.url === '/api/openapi.json' ||
        request.url === '/docs'
      ) {
        return;
      }
      const headerKey = request.headers['x-api-key'];
      const bearer = request.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (headerKey !== expected && bearer !== expected) {
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Provide a valid x-api-key header or Bearer token.',
        });
      }
    });
  }

  // System & Docs
  app.get('/api/health', async () => {
    const jenkinsCfg = db.getStoredJenkinsConfig();
    return {
      status: 'ok',
      service: 'jenkins-drag-drop-baas',
      uptimeSeconds: Math.round(process.uptime()),
      pipelineCount: db.listPipelines().length,
      jenkinsConfigured: Boolean(jenkinsCfg),
      jenkinsUrl: jenkinsCfg?.url ?? null,
    };
  });

  app.get('/api/openapi.json', async (request) => {
    const host = request.headers.host || 'localhost:4000';
    return buildOpenApiSpec(`${request.protocol}://${host}`);
  });

  app.get('/docs', async (_request, reply) => {
    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Jenkins Drag & Drop BaaS — API Docs</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; }
    </style>
  </head>
  <body>
    <script id="api-reference" data-url="/api/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;
    return reply.type('text/html').send(html);
  });

  // Catalog (Prebuilt Drag & Drop Blocks + Templates)
  app.get('/api/catalog/blocks', async () => ({
    categories: CATEGORY_META,
    blocks: BLOCK_CATALOG,
  }));

  app.get('/api/catalog/templates', async () => ({
    templates: PIPELINE_TEMPLATES,
  }));

  // Compiler & Importer
  app.post('/api/compile', async (request, reply) => {
    const parsed = PipelineGraphSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid pipeline graph',
        details: parsed.error.flatten(),
      });
    }

    const compiled = compilePipelineGraph(parsed.data);
    const verifyWithJenkins = (request.query as { verifyWithJenkins?: string })?.verifyWithJenkins === 'true';

    let jenkinsValidation = null;
    if (verifyWithJenkins && compiled.valid) {
      const cfg = db.getStoredJenkinsConfig();
      if (cfg) {
        const client = new JenkinsCoreClient(cfg);
        jenkinsValidation = await client.validateJenkinsfile(compiled.jenkinsfile);
      }
    }

    return {
      ...compiled,
      jenkinsValidation,
    };
  });

  app.post('/api/import/jenkinsfile', async (request, reply) => {
    const bodySchema = z.object({ jenkinsfile: z.string().min(1) });
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid input',
        message: 'Provide { "jenkinsfile": "pipeline { ... }" }',
      });
    }
    const graph = parseJenkinsfileToGraph(parsed.data.jenkinsfile);
    const compiled = compilePipelineGraph(graph);
    return { graph, compiled };
  });

  // Pipelines CRUD
  app.get('/api/pipelines', async () => {
    const pipelines = db.listPipelines();
    return { pipelines };
  });

  app.post('/api/pipelines', async (request, reply) => {
    const parsed = CreatePipelineInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }
    const pipeline = db.createPipeline(parsed.data);
    const compiled = compilePipelineGraph(pipeline.graph);
    return reply.code(201).send({ pipeline, compiled });
  });

  app.get('/api/pipelines/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const compiled = compilePipelineGraph(pipeline.graph);
    return { pipeline, compiled };
  });

  app.put('/api/pipelines/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = UpdatePipelineInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }
    const updated = db.updatePipeline(id, parsed.data);
    if (!updated) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const compiled = compilePipelineGraph(updated.graph);
    return { pipeline: updated, compiled };
  });

  app.delete('/api/pipelines/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = db.deletePipeline(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    return { deleted: true, id };
  });

  app.post('/api/pipelines/:id/duplicate', async (request, reply) => {
    const { id } = request.params as { id: string };
    const source = db.getPipeline(id);
    if (!source) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const copy = db.createPipeline({
      name: `${source.name} (Copy)`,
      description: source.description,
      graph: source.graph,
    });
    return reply.code(201).send({ pipeline: copy });
  });

  app.get('/api/pipelines/:id/jenkinsfile', async (request, reply) => {
    const { id } = request.params as { id: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const compiled = compilePipelineGraph(pipeline.graph);
    return reply.type('text/plain; charset=utf-8').send(compiled.jenkinsfile);
  });

  app.get('/api/pipelines/:id/config.xml', async (request, reply) => {
    const { id } = request.params as { id: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const compiled = compilePipelineGraph(pipeline.graph);
    return reply.type('application/xml; charset=utf-8').send(compiled.jobConfigXml);
  });

  // Pipeline Runs & Real-time SSE Streaming
  app.post('/api/pipelines/:id/runs', async (request, reply) => {
    const { id } = request.params as { id: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    const parsed = TriggerRunInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid run options',
        details: parsed.error.flatten(),
      });
    }

    try {
      const run = await runManager.startRun(pipeline, parsed.data);
      return reply.code(202).send({ run });
    } catch (err) {
      return reply.code(400).send({
        error: 'Cannot start pipeline run',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/pipelines/:id/nodes/:nodeId/test', async (request, reply) => {
    const { id, nodeId } = request.params as { id: string; nodeId: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    try {
      const run = await runManager.startSingleNodeTest(pipeline, nodeId);
      return reply.code(202).send({ run });
    } catch (err) {
      return reply.code(400).send({
        error: 'Cannot test block',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/pipelines/:id/runs', async (request, reply) => {
    const { id } = request.params as { id: string };
    const pipeline = db.getPipeline(id);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }
    return { runs: db.listRunsForPipeline(id) };
  });

  app.get('/api/runs', async () => ({
    runs: db.listRecentRuns(),
  }));

  app.get('/api/runs/:runId', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const run = db.getRun(runId);
    if (!run) {
      return reply.code(404).send({ error: 'Run not found' });
    }
    return { run };
  });

  app.post('/api/runs/:runId/stop', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const run = await runManager.abortRun(runId);
    if (!run) {
      return reply.code(404).send({ error: 'Run not found' });
    }
    return { run };
  });

  app.get('/api/runs/:runId/stream', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const run = db.getRun(runId);
    if (!run) {
      return reply.code(404).send({ error: 'Run not found' });
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });

    const sendEvent = (ev: RunStreamEvent) => {
      reply.raw.write(`event: ${ev.type}\n`);
      reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
      if (ev.type === 'complete') {
        cleanup();
        reply.raw.end();
      }
    };

    const heartbeat = setInterval(() => {
      reply.raw.write(': keepalive\n\n');
    }, 15_000);

    let unsubscribe = () => {};
    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };

    unsubscribe = runManager.subscribe(runId, sendEvent);
    request.raw.on('close', cleanup);

    return reply;
  });

  // Jenkins Core Management
  app.get('/api/jenkins/config', async () => ({
    config: db.getPublicJenkinsConfig(),
  }));

  app.put('/api/jenkins/config', async (request, reply) => {
    const parsed = JenkinsConfigInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Invalid Jenkins config',
        details: parsed.error.flatten(),
      });
    }
    const saved = db.saveJenkinsConfig(parsed.data);
    return { config: saved };
  });

  app.post('/api/jenkins/test', async (request, reply) => {
    const body = request.body as Partial<{ url: string; username: string; token: string }> | undefined;
    const stored = db.getStoredJenkinsConfig();
    const target =
      body?.url && body?.username && body?.token
        ? { url: body.url, username: body.username, token: body.token }
        : stored;

    if (!target) {
      return reply.code(400).send({
        connected: false,
        error: 'No Jenkins Core URL or credentials configured yet.',
      });
    }

    const client = new JenkinsCoreClient(target);
    const status = await client.getStatus();
    return status;
  });

  app.get('/api/jenkins/status', async () => {
    const stored = db.getStoredJenkinsConfig();
    if (!stored) {
      return {
        connected: false,
        configured: false,
        url: null,
        error: 'Jenkins Core is not configured. Using built-in Sandbox runner until connected.',
      };
    }
    const client = new JenkinsCoreClient(stored);
    const status = await client.getStatus();
    return { configured: true, ...status };
  });

  app.post('/api/jenkins/sync/:pipelineId', async (request, reply) => {
    const { pipelineId } = request.params as { pipelineId: string };
    const pipeline = db.getPipeline(pipelineId);
    if (!pipeline) {
      return reply.code(404).send({ error: 'Pipeline not found' });
    }

    const compiled = compilePipelineGraph(pipeline.graph);
    if (!compiled.valid) {
      return reply.code(400).send({
        error: 'Pipeline has validation errors',
        diagnostics: compiled.diagnostics,
      });
    }

    const stored = db.getStoredJenkinsConfig();
    if (!stored) {
      return reply.code(400).send({
        error: 'Jenkins Core is not configured',
        message: 'Configure your Jenkins Core connection first.',
      });
    }

    try {
      const client = new JenkinsCoreClient(stored);
      const result = await client.upsertPipelineJob(pipeline.jenkinsJobName, compiled.jobConfigXml);
      return {
        synced: true,
        jobName: pipeline.jenkinsJobName,
        ...result,
      };
    } catch (err) {
      return reply.code(502).send({
        synced: false,
        error: err instanceof Error ? err.message : 'Failed to sync job to Jenkins Core',
      });
    }
  });

  app.addHook('onClose', async () => {
    db.close();
  });

  return { app, db, runManager };
}
