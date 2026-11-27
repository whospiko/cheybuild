import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, BuiltApp } from '../src/app.js';

describe('Jenkins Drag & Drop BaaS REST API', () => {
  let ctx: BuiltApp;

  beforeAll(async () => {
    ctx = await buildApp({
      databasePath: ':memory:',
      seedStarter: true,
    });
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('serves health, OpenAPI spec, docs, block catalog, and templates', async () => {
    const health = await ctx.app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');
    expect(health.json().pipelineCount).toBe(1);

    const spec = await ctx.app.inject({ method: 'GET', url: '/api/openapi.json' });
    expect(spec.statusCode).toBe(200);
    expect(spec.json().openapi).toBe('3.0.3');

    const docs = await ctx.app.inject({ method: 'GET', url: '/docs' });
    expect(docs.statusCode).toBe(200);
    expect(docs.body).toContain('scalar');

    const blocks = await ctx.app.inject({ method: 'GET', url: '/api/catalog/blocks' });
    expect(blocks.statusCode).toBe(200);
    expect(blocks.json().blocks.length).toBeGreaterThanOrEqual(12);

    const templates = await ctx.app.inject({ method: 'GET', url: '/api/catalog/templates' });
    expect(templates.statusCode).toBe(200);
    expect(templates.json().templates.length).toBeGreaterThanOrEqual(4);
  });

  it('creates, updates, exports, and runs a pipeline in Local Sandbox mode', async () => {
    const listRes = await ctx.app.inject({ method: 'GET', url: '/api/pipelines' });
    const starter = listRes.json().pipelines[0];
    expect(starter).toBeDefined();

    // Create a custom pipeline
    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/pipelines',
      payload: {
        name: 'Echo Test Pipeline',
        description: 'Runs a shell echo',
        graph: {
          version: '1.0',
          settings: {
            agent: { type: 'any' },
            environment: [{ key: 'GREETING', value: 'BaaS-Works' }],
            timeoutMinutes: 10,
            disableConcurrentBuilds: true,
            cleanWorkspaceBeforeBuild: false,
          },
          nodes: [
            {
              id: 't1',
              type: 'trigger_manual',
              label: 'Manual Start',
              position: { x: 0, y: 0 },
              config: { description: 'test' },
            },
            {
              id: 's1',
              type: 'run_command',
              label: 'Print Greeting',
              position: { x: 250, y: 0 },
              config: { command: 'echo "RESULT:$GREETING"', workingDir: '.' },
            },
          ],
          edges: [{ id: 'e1', source: 't1', target: 's1' }],
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdId = createRes.json().pipeline.id as string;

    // Export Jenkinsfile and XML
    const jfRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/pipelines/${createdId}/jenkinsfile`,
    });
    expect(jfRes.statusCode).toBe(200);
    expect(jfRes.body).toContain("GREETING = 'BaaS-Works'");

    const xmlRes = await ctx.app.inject({
      method: 'GET',
      url: `/api/pipelines/${createdId}/config.xml`,
    });
    expect(xmlRes.statusCode).toBe(200);
    expect(xmlRes.body).toContain('<flow-definition plugin="workflow-job">');

    // Run in Local Sandbox
    const runStart = await ctx.app.inject({
      method: 'POST',
      url: `/api/pipelines/${createdId}/runs`,
      payload: { targetMode: 'sandbox', triggeredBy: 'vitest' },
    });
    expect(runStart.statusCode).toBe(202);
    const runId = runStart.json().run.id as string;

    // Poll until completion
    let runState = runStart.json().run;
    for (let i = 0; i < 30 && runState.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 100));
      const check = await ctx.app.inject({ method: 'GET', url: `/api/runs/${runId}` });
      runState = check.json().run;
    }

    expect(runState.status).toBe('success');
    expect(runState.logs).toContain('RESULT:BaaS-Works');
    expect(runState.stages[0].logs).toContain('RESULT:BaaS-Works');

    // Single-node step test (n8n-style Execute Step)
    const stepTestRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/pipelines/${createdId}/nodes/s1/test`,
    });
    expect(stepTestRes.statusCode).toBe(202);
    let stepRun = stepTestRes.json().run;
    for (let i = 0; i < 30 && stepRun.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 80));
      const check = await ctx.app.inject({ method: 'GET', url: `/api/runs/${stepRun.id}` });
      stepRun = check.json().run;
    }
    expect(stepRun.status).toBe('success');
    expect(stepRun.logs).toContain('RESULT:BaaS-Works');

    // Duplicate pipeline (bodyless POST)
    const dupRes = await ctx.app.inject({
      method: 'POST',
      url: `/api/pipelines/${createdId}/duplicate`,
    });
    expect(dupRes.statusCode).toBe(201);
    const dupId = dupRes.json().pipeline.id as string;
    expect(dupRes.json().pipeline.name).toBe('Echo Test Pipeline (Copy)');

    // Delete duplicated & original pipelines (bodyless DELETE)
    const delDup = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/pipelines/${dupId}`,
    });
    expect(delDup.statusCode).toBe(200);
    expect(delDup.json().deleted).toBe(true);

    const delOrig = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/pipelines/${createdId}`,
    });
    expect(delOrig.statusCode).toBe(200);
    expect(delOrig.json().deleted).toBe(true);
  });

  it('enforces API key when configured', async () => {
    const secured = await buildApp({
      databasePath: ':memory:',
      apiKey: 'super-secret-key',
      seedStarter: false,
    });

    const unauth = await secured.app.inject({ method: 'GET', url: '/api/pipelines' });
    expect(unauth.statusCode).toBe(401);

    const auth = await secured.app.inject({
      method: 'GET',
      url: '/api/pipelines',
      headers: { 'x-api-key': 'super-secret-key' },
    });
    expect(auth.statusCode).toBe(200);

    await secured.app.close();
  });
});
