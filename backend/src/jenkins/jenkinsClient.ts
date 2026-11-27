export interface JenkinsConnectionSettings {
  url: string;
  username: string;
  token: string;
}

export interface JenkinsStatusResult {
  connected: boolean;
  url: string;
  jenkinsVersion?: string;
  nodeDescription?: string;
  numExecutors?: number;
  quietingDown?: boolean;
  installedPlugins?: Array<{ shortName: string; version: string; active: boolean }>;
  missingRecommendedPlugins?: string[];
  error?: string;
}

export interface JenkinsValidationResult {
  checkedWithJenkins: boolean;
  valid: boolean;
  messages: string[];
}

export interface JenkinsBuildProgress {
  building: boolean;
  result: 'SUCCESS' | 'FAILURE' | 'ABORTED' | 'UNSTABLE' | null;
  url: string;
  durationMs: number;
  stages: Array<{
    id: string;
    name: string;
    status: string;
    durationMillis: number;
  }>;
  logDelta: string;
  nextLogStart: number;
  hasMoreLogs: boolean;
}

const RECOMMENDED_PLUGINS = [
  'workflow-job',
  'workflow-cps',
  'workflow-aggregator',
  'pipeline-model-definition',
  'pipeline-stage-view',
  'git',
];

/**
 * HTTP Client wrapping the Jenkins Core REST API, CSRF Crumb Issuer,
 * Pipeline Model Definition validator, WorkflowJob XML provisioning,
 * and Pipeline Stage View / progressive log streaming.
 */
export class JenkinsCoreClient {
  private baseUrl: string;
  private authHeader: string;
  private cachedCrumb: { field: string; value: string } | null = null;

  constructor(private readonly config: JenkinsConnectionSettings) {
    this.baseUrl = config.url.replace(/\/+$/, '');
    const encoded = Buffer.from(`${config.username}:${config.token}`).toString('base64');
    this.authHeader = `Basic ${encoded}`;
  }

  private async request(
    path: string,
    init: RequestInit = {},
    needsCrumb = false
  ): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', this.authHeader);

    if (needsCrumb) {
      const crumb = await this.getCrumb();
      if (crumb) {
        headers.set(crumb.field, crumb.value);
      }
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(10_000),
    });

    // Retry once if CSRF crumb expired
    if (needsCrumb && res.status === 403 && this.cachedCrumb) {
      this.cachedCrumb = null;
      const fresh = await this.getCrumb();
      if (fresh) {
        headers.set(fresh.field, fresh.value);
        return fetch(`${this.baseUrl}${path}`, {
          ...init,
          headers,
          signal: init.signal ?? AbortSignal.timeout(10_000),
        });
      }
    }

    return res;
  }

  private async getCrumb(): Promise<{ field: string; value: string } | null> {
    if (this.cachedCrumb) return this.cachedCrumb;
    try {
      const res = await fetch(`${this.baseUrl}/crumbIssuer/api/json`, {
        headers: { Authorization: this.authHeader },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { crumbRequestField?: string; crumb?: string };
      if (data.crumbRequestField && data.crumb) {
        this.cachedCrumb = { field: data.crumbRequestField, value: data.crumb };
        return this.cachedCrumb;
      }
      return null;
    } catch {
      return null;
    }
  }

  async getStatus(): Promise<JenkinsStatusResult> {
    try {
      const res = await this.request('/api/json');
      if (!res.ok) {
        return {
          connected: false,
          url: this.baseUrl,
          error: `Jenkins returned HTTP ${res.status} (${res.statusText})`,
        };
      }

      const jenkinsVersion = res.headers.get('X-Jenkins') ?? 'unknown';
      const info = (await res.json()) as {
        nodeDescription?: string;
        numExecutors?: number;
        quietingDown?: boolean;
      };

      let installedPlugins: Array<{ shortName: string; version: string; active: boolean }> = [];
      let missingRecommendedPlugins: string[] = [];

      try {
        const pluginRes = await this.request('/pluginManager/api/json?depth=1');
        if (pluginRes.ok) {
          const pluginData = (await pluginRes.json()) as {
            plugins?: Array<{ shortName: string; version: string; active: boolean }>;
          };
          installedPlugins = (pluginData.plugins ?? []).map((p) => ({
            shortName: p.shortName,
            version: p.version,
            active: Boolean(p.active),
          }));
          const activeSet = new Set(
            installedPlugins.filter((p) => p.active).map((p) => p.shortName)
          );
          missingRecommendedPlugins = RECOMMENDED_PLUGINS.filter((p) => !activeSet.has(p));
        }
      } catch {
        // Plugin manager might be restricted for non-admin tokens
      }

      return {
        connected: true,
        url: this.baseUrl,
        jenkinsVersion,
        nodeDescription: info.nodeDescription,
        numExecutors: info.numExecutors,
        quietingDown: info.quietingDown,
        installedPlugins,
        missingRecommendedPlugins,
      };
    } catch (err) {
      return {
        connected: false,
        url: this.baseUrl,
        error: err instanceof Error ? err.message : 'Could not reach Jenkins Core server',
      };
    }
  }

  /**
   * Calls Jenkins Core's native Declarative Pipeline Linter (`/pipeline-model-converter/validate`).
   */
  async validateJenkinsfile(jenkinsfile: string): Promise<JenkinsValidationResult> {
    try {
      const form = new URLSearchParams();
      form.set('jenkinsfile', jenkinsfile);

      const res = await this.request(
        '/pipeline-model-converter/validate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        },
        true
      );

      if (!res.ok) {
        return {
          checkedWithJenkins: false,
          valid: true,
          messages: [`Jenkins validator returned HTTP ${res.status}`],
        };
      }

      const text = (await res.text()).trim();
      const isOk = text.toLowerCase().includes('jenkinsfile successfully validated');
      return {
        checkedWithJenkins: true,
        valid: isOk,
        messages: text ? text.split('\n').filter(Boolean) : [],
      };
    } catch (err) {
      return {
        checkedWithJenkins: false,
        valid: true,
        messages: [err instanceof Error ? err.message : 'Jenkins validator unreachable'],
      };
    }
  }

  /**
   * Creates or updates a Jenkins WorkflowJob using its config.xml definition.
   */
  async upsertPipelineJob(
    jobName: string,
    configXml: string
  ): Promise<{ action: 'created' | 'updated'; jobUrl: string }> {
    const safeName = encodeURIComponent(jobName);
    const check = await this.request(`/job/${safeName}/api/json`);

    if (check.ok) {
      const updateRes = await this.request(
        `/job/${safeName}/config.xml`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/xml; charset=utf-8' },
          body: configXml,
        },
        true
      );
      if (!updateRes.ok) {
        const body = await updateRes.text();
        throw new Error(`Failed to update Jenkins job "${jobName}": HTTP ${updateRes.status} ${body}`);
      }
      return { action: 'updated', jobUrl: `${this.baseUrl}/job/${safeName}/` };
    }

    const createRes = await this.request(
      `/createItem?name=${safeName}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml; charset=utf-8' },
        body: configXml,
      },
      true
    );
    if (!createRes.ok) {
      const body = await createRes.text();
      throw new Error(`Failed to create Jenkins job "${jobName}": HTTP ${createRes.status} ${body}`);
    }
    return { action: 'created', jobUrl: `${this.baseUrl}/job/${safeName}/` };
  }

  /**
   * Triggers a Jenkins build and resolves the assigned build number from the queue.
   */
  async triggerBuild(jobName: string): Promise<{ buildNumber: number; buildUrl: string }> {
    const safeName = encodeURIComponent(jobName);
    const triggerRes = await this.request(
      `/job/${safeName}/build`,
      { method: 'POST' },
      true
    );

    if (triggerRes.status !== 201 && triggerRes.status !== 200) {
      const text = await triggerRes.text();
      throw new Error(
        `Failed to trigger Jenkins build for "${jobName}": HTTP ${triggerRes.status} ${text}`
      );
    }

    const queueLocation = triggerRes.headers.get('Location');
    if (!queueLocation) {
      // Fallback: inspect lastBuild
      return this.waitForLatestBuildNumber(safeName);
    }

    const queuePath = queueLocation.startsWith('http')
      ? new URL(queueLocation).pathname
      : queueLocation;
    const apiPath = `${queuePath.replace(/\/+$/, '')}/api/json`;

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const qRes = await this.request(apiPath);
      if (qRes.ok) {
        const qData = (await qRes.json()) as {
          cancelled?: boolean;
          executable?: { number?: number; url?: string };
        };
        if (qData.cancelled) {
          throw new Error('Jenkins build was cancelled while waiting in queue.');
        }
        if (qData.executable?.number) {
          return {
            buildNumber: qData.executable.number,
            buildUrl:
              qData.executable.url ?? `${this.baseUrl}/job/${safeName}/${qData.executable.number}/`,
          };
        }
      }
      await new Promise((r) => setTimeout(r, 600));
    }

    throw new Error('Timed out waiting for Jenkins queue to assign a build number.');
  }

  private async waitForLatestBuildNumber(
    safeName: string
  ): Promise<{ buildNumber: number; buildUrl: string }> {
    const res = await this.request(`/job/${safeName}/lastBuild/api/json`);
    if (!res.ok) {
      throw new Error(`Could not determine build number for job ${safeName}`);
    }
    const data = (await res.json()) as { number: number; url: string };
    return { buildNumber: data.number, buildUrl: data.url };
  }

  async getBuildProgress(
    jobName: string,
    buildNumber: number,
    logStart = 0
  ): Promise<JenkinsBuildProgress> {
    const safeName = encodeURIComponent(jobName);
    const buildRes = await this.request(`/job/${safeName}/${buildNumber}/api/json`);
    if (!buildRes.ok) {
      throw new Error(`Failed to fetch Jenkins build #${buildNumber}: HTTP ${buildRes.status}`);
    }
    const buildInfo = (await buildRes.json()) as {
      building?: boolean;
      result?: 'SUCCESS' | 'FAILURE' | 'ABORTED' | 'UNSTABLE' | null;
      url?: string;
      duration?: number;
    };

    let stages: JenkinsBuildProgress['stages'] = [];
    try {
      const wfRes = await this.request(`/job/${safeName}/${buildNumber}/wfapi/describe`);
      if (wfRes.ok) {
        const wf = (await wfRes.json()) as {
          stages?: Array<{ id: string; name: string; status: string; durationMillis: number }>;
        };
        stages = wf.stages ?? [];
      }
    } catch {
      // wfapi optional if pipeline-stage-view isn't installed
    }

    const logRes = await this.request(
      `/job/${safeName}/${buildNumber}/logText/progressiveText?start=${logStart}`
    );
    const logDelta = logRes.ok ? await logRes.text() : '';
    const nextStartHeader = logRes.headers.get('X-Text-Size');
    const nextLogStart = nextStartHeader ? Number(nextStartHeader) : logStart + logDelta.length;
    const hasMoreLogs = logRes.headers.get('X-More-Data') === 'true';

    return {
      building: Boolean(buildInfo.building),
      result: buildInfo.result ?? null,
      url: buildInfo.url ?? `${this.baseUrl}/job/${safeName}/${buildNumber}/`,
      durationMs: buildInfo.duration ?? 0,
      stages,
      logDelta,
      nextLogStart: Number.isFinite(nextLogStart) ? nextLogStart : logStart,
      hasMoreLogs,
    };
  }

  async abortBuild(jobName: string, buildNumber: number): Promise<void> {
    const safeName = encodeURIComponent(jobName);
    await this.request(`/job/${safeName}/${buildNumber}/stop`, { method: 'POST' }, true);
  }
}
