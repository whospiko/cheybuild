import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JenkinsCoreClient } from '../src/jenkins/jenkinsClient.js';

describe('JenkinsCoreClient integration against mock Jenkins Core HTTP server', () => {
  let server: http.Server;
  let baseUrl: string;
  let createdJobs = new Map<string, string>();
  let crumbCounter = 0;

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');

      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = Buffer.concat(chunks).toString('utf-8');

      // Verify Basic Auth
      if (req.headers.authorization !== `Basic ${Buffer.from('admin:token123').toString('base64')}`) {
        res.writeHead(401);
        res.end('Unauthorized');
        return;
      }

      if (url.pathname === '/crumbIssuer/api/json') {
        crumbCounter += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            crumbRequestField: 'Jenkins-Crumb',
            crumb: `crumb-${crumbCounter}`,
          })
        );
        return;
      }

      if (url.pathname === '/api/json') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'X-Jenkins': '2.479.1',
        });
        res.end(JSON.stringify({ nodeDescription: 'built-in node', numExecutors: 4 }));
        return;
      }

      if (url.pathname === '/pluginManager/api/json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            plugins: [
              { shortName: 'workflow-job', version: '1400', active: true },
              { shortName: 'workflow-cps', version: '3900', active: true },
              { shortName: 'workflow-aggregator', version: '600', active: true },
              { shortName: 'pipeline-model-definition', version: '2.2', active: true },
              { shortName: 'pipeline-stage-view', version: '2.34', active: true },
              { shortName: 'git', version: '5.5', active: true },
            ],
          })
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/pipeline-model-converter/validate') {
        if (!req.headers['jenkins-crumb']) {
          res.writeHead(403);
          res.end('No crumb');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('Jenkinsfile successfully validated.\n');
        return;
      }

      if (url.pathname.startsWith('/job/') && url.pathname.endsWith('/api/json') && !url.pathname.includes('/1/')) {
        const jobName = decodeURIComponent(url.pathname.split('/')[2]);
        if (!createdJobs.has(jobName)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ name: jobName }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/createItem') {
        const name = url.searchParams.get('name') ?? 'unnamed';
        createdJobs.set(name, body);
        res.writeHead(200);
        res.end();
        return;
      }

      if (req.method === 'POST' && url.pathname.endsWith('/config.xml')) {
        const jobName = decodeURIComponent(url.pathname.split('/')[2]);
        createdJobs.set(jobName, body);
        res.writeHead(200);
        res.end();
        return;
      }

      if (req.method === 'POST' && url.pathname.endsWith('/build')) {
        res.writeHead(201, { Location: `${baseUrl}/queue/item/42/` });
        res.end();
        return;
      }

      if (url.pathname === '/queue/item/42/api/json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            executable: { number: 1, url: `${baseUrl}/job/demo-job/1/` },
          })
        );
        return;
      }

      if (url.pathname === '/job/demo-job/1/api/json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            building: false,
            result: 'SUCCESS',
            duration: 1200,
            url: `${baseUrl}/job/demo-job/1/`,
          })
        );
        return;
      }

      if (url.pathname === '/job/demo-job/1/wfapi/describe') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            stages: [{ id: '6', name: 'Prepare & Greet', status: 'SUCCESS', durationMillis: 450 }],
          })
        );
        return;
      }

      if (url.pathname === '/job/demo-job/1/logText/progressiveText') {
        res.writeHead(200, {
          'Content-Type': 'text/plain',
          'X-Text-Size': '28',
          'X-More-Data': 'false',
        });
        res.end('[Pipeline] Start of Pipeline\n');
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('connects, checks plugins, validates Jenkinsfile, upserts job XML, triggers and reads progress', async () => {
    const client = new JenkinsCoreClient({
      url: baseUrl,
      username: 'admin',
      token: 'token123',
    });

    const status = await client.getStatus();
    expect(status.connected).toBe(true);
    expect(status.jenkinsVersion).toBe('2.479.1');
    expect(status.missingRecommendedPlugins).toEqual([]);

    const val = await client.validateJenkinsfile('pipeline { agent any }');
    expect(val.checkedWithJenkins).toBe(true);
    expect(val.valid).toBe(true);

    const createRes = await client.upsertPipelineJob('demo-job', '<flow-definition/>');
    expect(createRes.action).toBe('created');

    const updateRes = await client.upsertPipelineJob('demo-job', '<flow-definition updated="1"/>');
    expect(updateRes.action).toBe('updated');

    const triggered = await client.triggerBuild('demo-job');
    expect(triggered.buildNumber).toBe(1);

    const progress = await client.getBuildProgress('demo-job', 1, 0);
    expect(progress.building).toBe(false);
    expect(progress.result).toBe('SUCCESS');
    expect(progress.stages).toHaveLength(1);
    expect(progress.logDelta).toContain('Start of Pipeline');
  });
});
