/**
 * OpenAPI 3.0 specification for the Jenkins Drag & Drop Backend-as-a-Service (BaaS).
 */
export function buildOpenApiSpec(serverUrl = 'http://localhost:4000') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Jenkins Drag & Drop BaaS API',
      version: '1.0.0',
      description:
        'Backend-as-a-Service that powers beginner-friendly drag-and-drop CI/CD pipelines backed by Jenkins Core.',
    },
    servers: [{ url: serverUrl }],
    tags: [
      { name: 'System', description: 'Service health and API documentation' },
      { name: 'Catalog', description: 'Prebuilt drag-and-drop blocks and beginner templates' },
      { name: 'Compiler', description: 'Compile visual graphs to Jenkinsfile & WorkflowJob XML' },
      { name: 'Pipelines', description: 'CRUD operations for visual pipelines' },
      { name: 'Runs', description: 'Execute pipelines and stream live logs via SSE' },
      { name: 'Jenkins Core', description: 'Connect, validate, and sync with Jenkins Core' },
    ],
    paths: {
      '/api/health': {
        get: { tags: ['System'], summary: 'Health check', responses: { '200': { description: 'OK' } } },
      },
      '/api/catalog/blocks': {
        get: {
          tags: ['Catalog'],
          summary: 'List prebuilt drag-and-drop blocks',
          responses: { '200': { description: 'Block definitions and categories' } },
        },
      },
      '/api/catalog/templates': {
        get: {
          tags: ['Catalog'],
          summary: 'List beginner starter templates',
          responses: { '200': { description: 'Starter pipeline graphs' } },
        },
      },
      '/api/compile': {
        post: {
          tags: ['Compiler'],
          summary: 'Compile visual pipeline graph to Declarative Jenkinsfile & config.xml',
          responses: { '200': { description: 'Compilation result with diagnostics' } },
        },
      },
      '/api/import/jenkinsfile': {
        post: {
          tags: ['Compiler'],
          summary: 'Reverse-parse a Declarative Jenkinsfile into a visual drag-and-drop graph',
          responses: { '200': { description: 'Visual PipelineGraph' } },
        },
      },
      '/api/pipelines': {
        get: { tags: ['Pipelines'], summary: 'List all pipelines', responses: { '200': { description: 'Pipeline list' } } },
        post: { tags: ['Pipelines'], summary: 'Create a pipeline', responses: { '201': { description: 'Created' } } },
      },
      '/api/pipelines/{id}': {
        get: { tags: ['Pipelines'], summary: 'Get pipeline by ID', responses: { '200': { description: 'Pipeline' } } },
        put: { tags: ['Pipelines'], summary: 'Update pipeline', responses: { '200': { description: 'Updated' } } },
        delete: { tags: ['Pipelines'], summary: 'Delete pipeline', responses: { '200': { description: 'Deleted' } } },
      },
      '/api/pipelines/{id}/jenkinsfile': {
        get: {
          tags: ['Pipelines'],
          summary: 'Export raw Declarative Jenkinsfile',
          responses: { '200': { description: 'Jenkinsfile text' } },
        },
      },
      '/api/pipelines/{id}/config.xml': {
        get: {
          tags: ['Pipelines'],
          summary: 'Export Jenkins WorkflowJob config.xml',
          responses: { '200': { description: 'XML' } },
        },
      },
      '/api/pipelines/{id}/runs': {
        get: { tags: ['Runs'], summary: 'List runs for a pipeline', responses: { '200': { description: 'Run history' } } },
        post: {
          tags: ['Runs'],
          summary: 'Trigger a pipeline run (sandbox or jenkins mode)',
          responses: { '202': { description: 'Run started' } },
        },
      },
      '/api/pipelines/{id}/nodes/{nodeId}/test': {
        post: {
          tags: ['Runs'],
          summary: 'Execute a single block in isolation (n8n-style step test)',
          responses: { '202': { description: 'Step test started' } },
        },
      },
      '/api/runs/{runId}/stream': {
        get: {
          tags: ['Runs'],
          summary: 'SSE real-time stream of stage status and console logs',
          responses: { '200': { description: 'text/event-stream' } },
        },
      },
      '/api/runs/{runId}/stop': {
        post: { tags: ['Runs'], summary: 'Abort a running pipeline', responses: { '200': { description: 'Aborted' } } },
      },
      '/api/jenkins/status': {
        get: { tags: ['Jenkins Core'], summary: 'Check Jenkins Core connection and plugins', responses: { '200': { description: 'Status' } } },
      },
      '/api/jenkins/config': {
        get: { tags: ['Jenkins Core'], summary: 'Get Jenkins Core config (masked token)', responses: { '200': { description: 'Config' } } },
        put: { tags: ['Jenkins Core'], summary: 'Update Jenkins Core credentials', responses: { '200': { description: 'Saved' } } },
      },
      '/api/jenkins/test': {
        post: { tags: ['Jenkins Core'], summary: 'Test Jenkins Core connection', responses: { '200': { description: 'Test result' } } },
      },
      '/api/jenkins/sync/{pipelineId}': {
        post: { tags: ['Jenkins Core'], summary: 'Create or update WorkflowJob in Jenkins Core', responses: { '200': { description: 'Synced' } } },
      },
    },
  };
}
