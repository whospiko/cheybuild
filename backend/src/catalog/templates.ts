import { PipelineTemplate } from '../types/pipeline.js';

/**
 * Starter templates designed so beginners can load a working drag-and-drop
 * Jenkins pipeline in one click and customize blocks without writing code.
 */
export const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  {
    id: 'beginner-hello-ci',
    name: 'Beginner: Hello CI Pipeline',
    difficulty: 'Beginner',
    badge: 'Recommended Start',
    description:
      'A gentle 4-step pipeline that greets you, runs a quick check, saves an artifact, and cleans up.',
    estimatedTime: '~10 sec',
    graph: {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [{ key: 'APP_ENV', value: 'learning' }],
        timeoutMinutes: 15,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: false,
      },
      nodes: [
        {
          id: 'n-trigger',
          type: 'trigger_manual',
          label: 'Manual Start',
          position: { x: 60, y: 180 },
          config: { description: 'Starter pipeline run' },
        },
        {
          id: 'n-hello',
          type: 'run_command',
          label: 'Prepare & Greet',
          position: { x: 440, y: 180 },
          config: {
            command: 'echo "Hello from Jenkins Drag & Drop Studio!" && mkdir -p dist && echo "build-ok" > dist/status.txt',
            workingDir: '.',
          },
        },
        {
          id: 'n-test',
          type: 'run_command',
          label: 'Verify Output',
          position: { x: 820, y: 180 },
          config: {
            command: 'cat dist/status.txt',
            workingDir: '.',
          },
        },
        {
          id: 'n-post',
          type: 'post_action',
          label: 'Always Cleanup',
          position: { x: 1200, y: 180 },
          config: {
            condition: 'always',
            cleanWorkspace: false,
            message: 'Hello CI Pipeline completed!',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'n-trigger', target: 'n-hello' },
        { id: 'e2', source: 'n-hello', target: 'n-test' },
        { id: 'e3', source: 'n-test', target: 'n-post' },
      ],
    },
  },
  {
    id: 'nodejs-ci-parallel',
    name: 'Node.js CI (Parallel Lint & Test)',
    difficulty: 'Beginner',
    badge: 'Popular',
    description:
      'Downloads your repo, installs npm packages, runs Lint & Tests in parallel, then builds and archives.',
    estimatedTime: '~1 min',
    graph: {
      version: '1.0',
      settings: {
        agent: { type: 'docker', dockerImage: 'node:22-alpine' },
        environment: [{ key: 'NODE_ENV', value: 'test' }],
        timeoutMinutes: 30,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: true,
        parallelFailFast: true,
      },
      nodes: [
        {
          id: 'n1',
          type: 'trigger_git_poll',
          label: 'On Code Change',
          position: { x: 40, y: 200 },
          config: { interval: 'H/5 * * * *' },
        },
        {
          id: 'n2',
          type: 'git_checkout',
          label: 'Download Code',
          position: { x: 420, y: 200 },
          config: {
            repoUrl: 'https://github.com/example/node-starter.git',
            branch: 'main',
            shallowClone: true,
          },
        },
        {
          id: 'n3',
          type: 'install_deps',
          label: 'Install npm Packages',
          position: { x: 800, y: 200 },
          config: { ecosystem: 'node-npm', workingDir: '.' },
        },
        {
          id: 'n4',
          type: 'lint_code',
          label: 'Check Code Style',
          position: { x: 1180, y: 110 },
          config: { tool: 'npm-lint', failOnError: true },
        },
        {
          id: 'n5',
          type: 'run_tests',
          label: 'Run Unit Tests',
          position: { x: 1180, y: 290 },
          config: { framework: 'npm-test', customCommand: '', retryCount: 1 },
        },
        {
          id: 'n6',
          type: 'archive_artifacts',
          label: 'Save Build Outputs',
          position: { x: 1560, y: 200 },
          config: { pattern: 'dist/**', allowEmpty: true },
        },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n4' },
        { id: 'e4', source: 'n3', target: 'n5' },
        { id: 'e5', source: 'n4', target: 'n6' },
        { id: 'e6', source: 'n5', target: 'n6' },
      ],
    },
  },
  {
    id: 'python-quality-pipeline',
    name: 'Python Test, Lint & Security',
    difficulty: 'Beginner',
    badge: 'Python',
    description:
      'Installs pip dependencies, runs Ruff linter and pytest, audits packages, and notifies on finish.',
    estimatedTime: '~1 min',
    graph: {
      version: '1.0',
      settings: {
        agent: { type: 'docker', dockerImage: 'python:3.12-slim' },
        environment: [{ key: 'PYTHONUNBUFFERED', value: '1' }],
        timeoutMinutes: 25,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: true,
        parallelFailFast: true,
      },
      nodes: [
        {
          id: 'p1',
          type: 'trigger_manual',
          label: 'Manual Start',
          position: { x: 50, y: 180 },
          config: { description: 'Run Python checks' },
        },
        {
          id: 'p2',
          type: 'git_checkout',
          label: 'Download Python Repo',
          position: { x: 430, y: 180 },
          config: {
            repoUrl: 'https://github.com/example/python-api.git',
            branch: 'main',
            shallowClone: true,
          },
        },
        {
          id: 'p3',
          type: 'install_deps',
          label: 'Install pip Requirements',
          position: { x: 810, y: 180 },
          config: { ecosystem: 'python-pip', workingDir: '.' },
        },
        {
          id: 'p4',
          type: 'lint_code',
          label: 'Ruff Style Check',
          position: { x: 1190, y: 95 },
          config: { tool: 'python-ruff', failOnError: true },
        },
        {
          id: 'p5',
          type: 'run_tests',
          label: 'Pytest Suite',
          position: { x: 1190, y: 265 },
          config: { framework: 'python-pytest', customCommand: '', retryCount: 0 },
        },
        {
          id: 'p6',
          type: 'notify_webhook',
          label: 'Notify Team',
          position: { x: 1570, y: 180 },
          config: {
            channelType: 'console',
            webhookUrl: '',
            message: 'Python CI checks passed!',
          },
        },
      ],
      edges: [
        { id: 'pe1', source: 'p1', target: 'p2' },
        { id: 'pe2', source: 'p2', target: 'p3' },
        { id: 'pe3', source: 'p3', target: 'p4' },
        { id: 'pe4', source: 'p3', target: 'p5' },
        { id: 'pe5', source: 'p4', target: 'p6' },
        { id: 'pe6', source: 'p5', target: 'p6' },
      ],
    },
  },
  {
    id: 'docker-release-approval',
    name: 'Docker Build & Production Approval',
    difficulty: 'Intermediate',
    badge: 'CD Release',
    description:
      'Builds a Docker image, runs a security scan, pauses for human approval, and finishes with cleanup.',
    estimatedTime: '~2 min',
    graph: {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [{ key: 'DOCKER_BUILDKIT', value: '1' }],
        timeoutMinutes: 45,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: false,
      },
      nodes: [
        {
          id: 'd1',
          type: 'trigger_cron',
          label: 'Nightly Release Check',
          position: { x: 40, y: 180 },
          config: { cron: 'H 2 * * *' },
        },
        {
          id: 'd2',
          type: 'git_checkout',
          label: 'Checkout Main',
          position: { x: 420, y: 180 },
          config: {
            repoUrl: 'https://github.com/example/service.git',
            branch: 'main',
            shallowClone: true,
          },
        },
        {
          id: 'd3',
          type: 'build_docker',
          label: 'Build Container',
          position: { x: 800, y: 180 },
          config: {
            imageName: 'example/service',
            tag: '${BUILD_NUMBER}',
            dockerfile: 'Dockerfile',
            pushToRegistry: false,
          },
        },
        {
          id: 'd4',
          type: 'security_scan',
          label: 'Scan Vulnerabilities',
          position: { x: 1180, y: 180 },
          config: { scanner: 'trivy-fs', blockOnHigh: false },
        },
        {
          id: 'd5',
          type: 'approval_gate',
          label: 'Approve Release',
          position: { x: 1560, y: 180 },
          config: {
            message: 'Container passed scan. Approve release?',
            okLabel: 'Ship It',
          },
        },
        {
          id: 'd6',
          type: 'post_action',
          label: 'Cleanup Workspace',
          position: { x: 1940, y: 180 },
          config: {
            condition: 'always',
            cleanWorkspace: true,
            message: 'Release pipeline finished.',
          },
        },
      ],
      edges: [
        { id: 'de1', source: 'd1', target: 'd2' },
        { id: 'de2', source: 'd2', target: 'd3' },
        { id: 'de3', source: 'd3', target: 'd4' },
        { id: 'de4', source: 'd4', target: 'd5' },
        { id: 'de5', source: 'd5', target: 'd6' },
      ],
    },
  },
  {
    id: 'standard-build-test-deploy',
    name: 'Standard CI/CD (Build -> Test -> Deploy)',
    difficulty: 'Beginner',
    badge: 'Sequential Flow',
    description:
      'Classic sequential Build, Test, Deploy stages with Always cleanup post-action.',
    estimatedTime: '~30 sec',
    graph: {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 30,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: false,
        parallelFailFast: false,
      },
      nodes: [
        {
          id: 'seq-0',
          type: 'trigger_manual',
          label: 'Manual Start',
          position: { x: 40, y: 180 },
          config: { description: 'Trigger Build -> Test -> Deploy' },
        },
        {
          id: 'seq-1',
          type: 'run_command',
          label: 'Build',
          position: { x: 420, y: 180 },
          config: {
            command: 'echo "Compiling application..."',
            workingDir: '.',
          },
        },
        {
          id: 'seq-2',
          type: 'run_tests',
          label: 'Test',
          position: { x: 800, y: 180 },
          config: {
            framework: 'custom',
            customCommand: 'echo "Running unit tests..."',
            retryCount: 0,
          },
        },
        {
          id: 'seq-3',
          type: 'run_command',
          label: 'Deploy',
          position: { x: 1180, y: 180 },
          config: {
            command: 'echo "Deploying to production..."',
            workingDir: '.',
          },
        },
        {
          id: 'seq-4',
          type: 'post_action',
          label: 'Always Cleanup',
          position: { x: 1560, y: 180 },
          config: {
            condition: 'always',
            cleanWorkspace: true,
            message: 'Pipeline finished. Cleaning up workspace...',
          },
        },
      ],
      edges: [
        { id: 'se1', source: 'seq-0', target: 'seq-1' },
        { id: 'se2', source: 'seq-1', target: 'seq-2' },
        { id: 'se3', source: 'seq-2', target: 'seq-3' },
        { id: 'se4', source: 'seq-3', target: 'seq-4' },
      ],
    },
  },
];
