import { describe, expect, it } from 'vitest';
import { PIPELINE_TEMPLATES } from '../src/catalog/templates.js';
import { compilePipelineGraph } from '../src/compiler/jenkinsfileCompiler.js';
import { parseJenkinsfileToGraph } from '../src/compiler/jenkinsfileParser.js';
import { executeLocalSandbox } from '../src/runner/localSandboxRunner.js';
import { PipelineGraph } from '../src/types/pipeline.js';

describe('Jenkinsfile Compiler & Reverse Parser', () => {
  it('compiles all starter templates into valid Jenkinsfiles and WorkflowJob XML', () => {
    const categories = new Set<string>();
    for (const tpl of PIPELINE_TEMPLATES) {
      expect(['getting-started', 'parallel-ci', 'multi-env-cd']).toContain(tpl.category);
      categories.add(tpl.category);
      const compiled = compilePipelineGraph(tpl.graph);
      expect(compiled.valid, `Template ${tpl.id} should be valid`).toBe(true);
      expect(compiled.jenkinsfile).toContain('pipeline {');
      expect(compiled.jenkinsfile).toContain('stages {');
      const isMultibranch = tpl.graph.nodes.some((n) => n.type === 'trigger_multibranch');
      if (isMultibranch) {
        expect(compiled.jobConfigXml).toContain(
          '<org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject plugin="workflow-multibranch">'
        );
      } else {
        expect(compiled.jobConfigXml).toContain('<flow-definition plugin="workflow-job">');
        expect(compiled.jobConfigXml).toContain('<sandbox>true</sandbox>');
      }
    }
    expect(categories.size).toBe(3);
  });

  it('generates parallel stages when sibling branches share a topological wave', () => {
    const nodeCi = PIPELINE_TEMPLATES.find((t) => t.id === 'nodejs-ci-parallel')!;
    const compiled = compilePipelineGraph(nodeCi.graph);

    expect(compiled.valid).toBe(true);
    expect(compiled.jenkinsfile).toContain("image 'node:22-alpine'");
    expect(compiled.jenkinsfile).toContain("pollSCM('H/5 * * * *')");
    expect(compiled.jenkinsfile).toContain('parallel {');
    expect(compiled.jenkinsfile).toContain("stage('Check Code Style')");
    expect(compiled.jenkinsfile).toContain("stage('Run Unit Tests')");
  });

  it('detects cycles with a beginner-friendly diagnostic error', () => {
    const cyclicGraph: PipelineGraph = {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 15,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: false,
      },
      nodes: [
        {
          id: 'a',
          type: 'run_command',
          label: 'Step A',
          position: { x: 0, y: 0 },
          config: { command: 'echo a', workingDir: '.' },
        },
        {
          id: 'b',
          type: 'run_command',
          label: 'Step B',
          position: { x: 200, y: 0 },
          config: { command: 'echo b', workingDir: '.' },
        },
      ],
      edges: [
        { id: 'e1', source: 'a', target: 'b' },
        { id: 'e2', source: 'b', target: 'a' },
      ],
    };

    const compiled = compilePipelineGraph(cyclicGraph);
    expect(compiled.valid).toBe(false);
    expect(compiled.diagnostics.some((d) => d.code === 'CYCLE_DETECTED')).toBe(true);
  });

  it('flags missing required fields and escapes XML special characters', () => {
    const graph: PipelineGraph = {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 10,
        disableConcurrentBuilds: false,
        cleanWorkspaceBeforeBuild: false,
      },
      nodes: [
        {
          id: 'g1',
          type: 'git_checkout',
          label: 'Checkout <App>',
          position: { x: 0, y: 0 },
          config: { repoUrl: '', branch: 'main', shallowClone: false },
        },
      ],
      edges: [],
    };

    const compiled = compilePipelineGraph(graph);
    expect(compiled.valid).toBe(false);
    expect(compiled.diagnostics.some((d) => d.code === 'MISSING_REQUIRED_FIELD')).toBe(true);
    expect(compiled.jobConfigXml).toContain('&lt;App&gt;');
  });

  it('reverse-parses a Declarative Jenkinsfile into a visual drag-and-drop graph', () => {
    const raw = `pipeline {
      agent { docker { image 'python:3.12-slim' } }
      triggers { cron('H 2 * * *') }
      stages {
        stage('Download') {
          steps { git branch: 'main', url: 'https://github.com/org/repo.git' }
        }
        stage('Test') {
          steps { sh 'pytest' }
        }
      }
    }`;

    const graph = parseJenkinsfileToGraph(raw);
    expect(graph.settings.agent).toEqual({ type: 'docker', dockerImage: 'python:3.12-slim' });
    expect(graph.nodes.some((n) => n.type === 'trigger_cron')).toBe(true);
    expect(graph.nodes.some((n) => n.type === 'git_checkout')).toBe(true);
    expect(graph.nodes.some((n) => n.type === 'run_tests')).toBe(true);

    const recompiled = compilePipelineGraph(graph);
    expect(recompiled.valid).toBe(true);
  });

  it('compiles n8n-style node flow controls: disabled, whenBranch, and onError continue', () => {
    const graph: PipelineGraph = {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 15,
        disableConcurrentBuilds: true,
        cleanWorkspaceBeforeBuild: false,
      },
      nodes: [
        {
          id: 'n1',
          type: 'run_command',
          label: 'Disabled Step',
          position: { x: 0, y: 0 },
          disabled: true,
          config: { command: '', workingDir: '.' },
        },
        {
          id: 'n2',
          type: 'run_command',
          label: 'Main Deploy',
          position: { x: 250, y: 0 },
          whenBranch: 'main',
          onError: 'continue',
          config: { command: 'echo deploy', workingDir: '.' },
        },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    };

    const compiled = compilePipelineGraph(graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.jenkinsfile).toContain('when { expression { return false } }');
    expect(compiled.jenkinsfile).toContain("when { branch 'main' }");
    expect(compiled.jenkinsfile).toContain("catchError(buildResult: 'SUCCESS', stageResult: 'UNSTABLE')");
  });

  it('imports & compiles standard sequential Build -> Test -> Deploy + post { always } flow', () => {
    const sequentialJenkinsfile = `pipeline {
      agent any
      stages {
        stage('Build') {
          steps {
            echo 'Compiling application...'
            sh 'mvn clean package'
          }
        }
        stage('Test') {
          steps {
            echo 'Running unit tests...'
            sh 'mvn test'
          }
        }
        stage('Deploy') {
          steps {
            echo 'Deploying to production...'
            sh './deploy.sh'
          }
        }
      }
      post {
        always {
          echo 'Pipeline finished. Cleaning up workspace...'
        }
      }
    }`;

    const graph = parseJenkinsfileToGraph(sequentialJenkinsfile);
    expect(graph.nodes.map((n) => n.label)).toEqual([
      'Manual Start',
      'Build',
      'Test',
      'Deploy',
      'Always Cleanup',
    ]);
    const postNode = graph.nodes.find((n) => n.type === 'post_action')!;
    expect(postNode.config.condition).toBe('always');
    expect(postNode.config.message).toContain('Pipeline finished. Cleaning up workspace...');

    const compiled = compilePipelineGraph(graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.stagesOrder).toEqual([['Build'], ['Test'], ['Deploy']]);
    expect(compiled.jenkinsfile).toContain("stage('Build')");
    expect(compiled.jenkinsfile).toContain('mvn clean package');
    expect(compiled.jenkinsfile).toContain("stage('Test')");
    expect(compiled.jenkinsfile).toContain("stage('Deploy')");
    expect(compiled.jenkinsfile).toContain('post {');
    expect(compiled.jenkinsfile).toContain('always {');
  });

  it('imports & compiles parallel branches with failFast true into a visual diamond graph', () => {
    const parallelJenkinsfile = `pipeline {
      agent any
      stages {
        stage('Build') {
          steps { echo 'Building code...' }
        }
        stage('Quality Checks') {
          parallel failFast: true {
            stage('Unit Tests') { steps { echo 'Running unit tests...' } }
            stage('Integration Tests') { steps { echo 'Running integration tests...' } }
            stage('Static Analysis') { steps { echo 'Checking code style...' } }
          }
        }
        stage('Deploy') {
          steps { echo 'Deploying...' }
        }
      }
    }`;

    const graph = parseJenkinsfileToGraph(parallelJenkinsfile);
    expect(graph.settings.parallelFailFast).toBe(true);

    const buildNode = graph.nodes.find((n) => n.label === 'Build')!;
    const unitNode = graph.nodes.find((n) => n.label === 'Unit Tests')!;
    const intNode = graph.nodes.find((n) => n.label === 'Integration Tests')!;
    const lintNode = graph.nodes.find((n) => n.label === 'Static Analysis')!;
    const deployNode = graph.nodes.find((n) => n.label === 'Deploy')!;

    expect(unitNode.position.x).toBe(intNode.position.x);
    expect(intNode.position.x).toBe(lintNode.position.x);
    expect(graph.edges.some((e) => e.source === buildNode.id && e.target === unitNode.id)).toBe(true);
    expect(graph.edges.some((e) => e.source === buildNode.id && e.target === intNode.id)).toBe(true);
    expect(graph.edges.some((e) => e.source === buildNode.id && e.target === lintNode.id)).toBe(true);
    expect(graph.edges.some((e) => e.source === lintNode.id && e.target === deployNode.id)).toBe(true);

    const compiled = compilePipelineGraph(graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.stagesOrder).toEqual([
      ['Build'],
      ['Unit Tests', 'Integration Tests', 'Static Analysis'],
      ['Deploy'],
    ]);
    expect(compiled.jenkinsfile).toContain('failFast true');
    expect(compiled.jenkinsfile).toContain('parallel {');
  });

  it('enforces sequential stage gating, post-actions, and parallel failFast in sandbox execution', async () => {
    const seqGraph: PipelineGraph = {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 5,
        disableConcurrentBuilds: false,
        cleanWorkspaceBeforeBuild: false,
        parallelFailFast: false,
      },
      nodes: [
        {
          id: 'b',
          type: 'run_command',
          label: 'Build',
          position: { x: 0, y: 0 },
          config: { command: 'exit 1', workingDir: '.' },
        },
        {
          id: 't',
          type: 'run_command',
          label: 'Test',
          position: { x: 380, y: 0 },
          config: { command: 'echo SHOULD_NOT_RUN', workingDir: '.' },
        },
        {
          id: 'p',
          type: 'post_action',
          label: 'Always Cleanup',
          position: { x: 760, y: 0 },
          config: { condition: 'always', cleanWorkspace: false, message: 'Cleanup done' },
        },
      ],
      edges: [
        { id: 'e1', source: 'b', target: 't' },
        { id: 'e2', source: 't', target: 'p' },
      ],
    };

    let seqLogs = '';
    const seqCompiled = compilePipelineGraph(seqGraph);
    const seqRes = await executeLocalSandbox(
      'test-seq-fail',
      seqGraph,
      seqCompiled.stagesOrder,
      false,
      new AbortController().signal,
      {
        onLog: (c) => {
          seqLogs += c;
        },
        onStagesUpdate: () => undefined,
      }
    );
    expect(seqRes.status).toBe('failed');
    expect(seqRes.stages.find((s) => s.name === 'Build')?.status).toBe('failed');
    expect(seqRes.stages.find((s) => s.name === 'Test')?.status).toBe('skipped');
    expect(seqLogs).toContain('[post:always] Cleanup done');

    // Now test parallel failFast aborts slow sibling branch immediately
    const parGraph: PipelineGraph = {
      version: '1.0',
      settings: {
        agent: { type: 'any' },
        environment: [],
        timeoutMinutes: 5,
        disableConcurrentBuilds: false,
        cleanWorkspaceBeforeBuild: false,
        parallelFailFast: true,
      },
      nodes: [
        {
          id: 'fast-fail',
          type: 'run_command',
          label: 'Fast Failing Branch',
          position: { x: 200, y: 100 },
          config: { command: 'exit 1', workingDir: '.' },
        },
        {
          id: 'slow-sib',
          type: 'run_command',
          label: 'Slow Sibling Branch',
          position: { x: 200, y: 260 },
          config: { command: 'sleep 5 && echo SLOW_DONE', workingDir: '.' },
        },
        {
          id: 'post',
          type: 'post_action',
          label: 'Always Cleanup',
          position: { x: 600, y: 180 },
          config: { condition: 'always', cleanWorkspace: false, message: 'Post after failFast' },
        },
      ],
      edges: [
        { id: 'pe1', source: 'fast-fail', target: 'post' },
        { id: 'pe2', source: 'slow-sib', target: 'post' },
      ],
    };

    let parLogs = '';
    const startMs = Date.now();
    const parCompiled = compilePipelineGraph(parGraph);
    const parRes = await executeLocalSandbox(
      'test-par-failfast',
      parGraph,
      parCompiled.stagesOrder,
      false,
      new AbortController().signal,
      {
        onLog: (c) => {
          parLogs += c;
        },
        onStagesUpdate: () => undefined,
      }
    );
    expect(Date.now() - startMs).toBeLessThan(2500);
    expect(parRes.status).toBe('failed');
    expect(parRes.stages.find((s) => s.name === 'Fast Failing Branch')?.status).toBe('failed');
    expect(parRes.stages.find((s) => s.name === 'Slow Sibling Branch')?.status).toBe('skipped');
    expect(parLogs).toContain('[FAIL-FAST]');
    expect(parLogs).toContain('[post:always] Post after failFast');
  });

  it('compiles and runs real-world CheyBuild sequential and parallel quality templates in sandbox', async () => {
    const seqTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'standard-build-test-deploy')!;
    const parTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'cheybuild-parallel-quality')!;
    expect(seqTpl).toBeDefined();
    expect(parTpl).toBeDefined();

    const seqCompiled = compilePipelineGraph(seqTpl.graph);
    expect(seqCompiled.valid).toBe(true);
    expect(seqCompiled.stagesOrder).toEqual([
      ['Checkout CheyBuild'],
      ['Install Dependencies'],
      ['Build'],
      ['Test'],
      ['Deploy'],
    ]);
    expect(seqCompiled.jenkinsfile).toContain('post {');

    const parCompiled = compilePipelineGraph(parTpl.graph);
    expect(parCompiled.valid).toBe(true);
    expect(parCompiled.stagesOrder).toEqual([
      ['Checkout Repo'],
      ['Build & Install'],
      ['Unit Tests', 'Integration & Security', 'Static Analysis'],
      ['Deploy & Archive'],
    ]);
    expect(parCompiled.jenkinsfile).toContain('failFast true');
    expect(parCompiled.jenkinsfile).toContain('parallel {');

    const seqRun = await executeLocalSandbox(
      'tpl-seq-run',
      seqTpl.graph,
      seqCompiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined }
    );
    expect(seqRun.status).toBe('success');

    const parRun = await executeLocalSandbox(
      'tpl-par-run',
      parTpl.graph,
      parCompiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined }
    );
    expect(parRun.status).toBe('success');
  });

  it('imports, compiles, and enforces multi-env branch & parameterized promotion with credentials', async () => {
    const multiEnvJenkinsfile = `pipeline {
      agent any
      environment {
        APP_NAME = 'my-service'
      }
      stages {
        stage('Build & Unit Test') {
          steps {
            echo "Building \${APP_NAME}..."
          }
        }
        stage('Deploy to Dev') {
          when { branch 'develop' }
          environment {
            TARGET_ENV = 'dev'
            DEPLOY_CREDS = credentials('dev-server-creds')
          }
          steps {
            echo "Deploying to \${TARGET_ENV}..."
          }
        }
        stage('Deploy to QA') {
          when { branch 'release/*' }
          environment {
            TARGET_ENV = 'qa'
            DEPLOY_CREDS = credentials('qa-server-creds')
          }
          steps {
            echo "Deploying to \${TARGET_ENV}..."
          }
        }
        stage('Production Approval') {
          when { branch 'main' }
          steps {
            input message: 'Approve deployment to Production?', ok: 'Deploy to Prod'
          }
        }
        stage('Deploy to Production') {
          when { branch 'main' }
          environment {
            TARGET_ENV = 'prod'
            DEPLOY_CREDS = credentials('prod-server-creds')
          }
          steps {
            echo "Deploying to \${TARGET_ENV}..."
          }
        }
      }
      post {
        always {
          cleanWs()
        }
        failure {
          echo 'Pipeline failed! Triggering alert notifications...'
        }
      }
    }`;

    const graph = parseJenkinsfileToGraph(multiEnvJenkinsfile);
    expect(graph.settings.environment).toEqual([{ key: 'APP_NAME', value: 'my-service' }]);
    const qaNode = graph.nodes.find((n) => n.label === 'Deploy to QA')!;
    expect(qaNode.whenBranch).toBe('release/*');
    expect(qaNode.stageEnvironment).toEqual([{ key: 'TARGET_ENV', value: 'qa' }]);
    expect(qaNode.credentialsId).toBe('qa-server-creds');
    expect(graph.nodes.filter((n) => n.type === 'post_action').length).toBe(2);

    const compiled = compilePipelineGraph(graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.jenkinsfile).toContain("DEPLOY_CREDS = credentials('prod-server-creds')");
    expect(compiled.jenkinsfile).toContain("when { branch 'release/*' }");
    expect(compiled.jenkinsfile).toContain('always {');
    expect(compiled.jenkinsfile).toContain('failure {');

    // Run branch promotion in Sandbox on release/1.0 -> Deploy to QA runs, Dev & Prod skipped
    let qaLogs = '';
    const qaRun = await executeLocalSandbox(
      'multi-env-qa',
      graph,
      compiled.stagesOrder,
      false,
      new AbortController().signal,
      {
        onLog: (c) => {
          qaLogs += c;
        },
        onStagesUpdate: () => undefined,
      },
      { branch: 'release/1.0' }
    );
    expect(qaRun.status).toBe('success');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to QA')?.status).toBe('success');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to Dev')?.status).toBe('skipped');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to Production')?.status).toBe('skipped');
    expect(qaLogs).toContain("Bound 'qa-server-creds' to DEPLOY_CREDS (masked)");

    // Compile & run BOTH CheyBuild multi-env templates in Sandbox
    const branchTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'multi-env-branch-promotion')!;
    const branchCompiled = compilePipelineGraph(branchTpl.graph);
    expect(branchCompiled.valid).toBe(true);
    expect(branchCompiled.jenkinsfile).toContain('failFast true');
    expect(branchCompiled.jenkinsfile).toContain("archiveArtifacts artifacts: 'backend/dist/**,frontend/dist/**'");
    expect(branchCompiled.jenkinsfile).toContain("DEPLOY_CREDS = credentials('cheybuild-prod-creds')");

    const branchDevRun = await executeLocalSandbox(
      'multi-env-tpl-branch-dev',
      branchTpl.graph,
      branchCompiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined },
      { branch: 'develop' }
    );
    expect(branchDevRun.status).toBe('success');
    expect(branchDevRun.stages.find((s) => s.name === 'Deploy to Dev')?.status).toBe('success');
    expect(branchDevRun.stages.find((s) => s.name === 'Deploy to QA')?.status).toBe('skipped');
    expect(branchDevRun.stages.find((s) => s.name === 'Deploy to Production')?.status).toBe('skipped');

    const paramTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'multi-env-parameterized-promotion')!;
    const paramCompiled = compilePipelineGraph(paramTpl.graph);
    expect(paramCompiled.valid).toBe(true);
    expect(paramCompiled.jenkinsfile).toContain("choice(name: 'TARGET_ENV', choices: ['dev', 'qa', 'staging', 'prod']");
    expect(paramCompiled.jenkinsfile).toContain("when { expression { params.TARGET_ENV == 'staging' } }");
    expect(paramCompiled.jenkinsfile).toContain("when { expression { params.TARGET_ENV == 'prod' } }");

    const paramRun = await executeLocalSandbox(
      'multi-env-param-staging',
      paramTpl.graph,
      paramCompiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined },
      { targetEnv: 'staging' }
    );
    expect(paramRun.status).toBe('success');
    expect(paramRun.stages.find((s) => s.name === 'Deploy Dev')?.status).toBe('skipped');
    expect(paramRun.stages.find((s) => s.name === 'Deploy QA')?.status).toBe('skipped');
    expect(paramRun.stages.find((s) => s.name === 'Deploy Staging')?.status).toBe('success');
    expect(paramRun.stages.find((s) => s.name === 'Deploy Production')?.status).toBe('skipped');
  });

  it('propagates 3 canvas branch triggers automatically and generates Multibranch XML', async () => {
    const mbTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'multibranch-3-triggers')!;
    expect(mbTpl).toBeDefined();

    const compiled = compilePipelineGraph(mbTpl.graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.diagnostics.some((d) => d.code === 'DISCONNECTED_BLOCK')).toBe(false);
    expect(compiled.jenkinsfile).toContain("branch 'develop'");
    expect(compiled.jenkinsfile).toContain("branch 'release/*'");
    expect(compiled.jenkinsfile).toContain("branch 'main'");
    expect(compiled.jobConfigXml).toContain(
      '<org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject plugin="workflow-multibranch">'
    );
    expect(compiled.jobConfigXml).toContain('<includes>develop release/* main</includes>');
    expect(compiled.jobConfigXml).toContain('<scriptPath>Jenkinsfile</scriptPath>');

    // Sandbox test on release/1.0 runs QA only, skips Dev & Prod
    const qaRun = await executeLocalSandbox(
      'mb3-qa-run',
      mbTpl.graph,
      compiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined },
      { branch: 'release/1.0' }
    );
    expect(qaRun.status).toBe('success');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to Dev')?.status).toBe('skipped');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to QA')?.status).toBe('success');
    expect(qaRun.stages.find((s) => s.name === 'Production Approval')?.status).toBe('skipped');
    expect(qaRun.stages.find((s) => s.name === 'Deploy to Production')?.status).toBe('skipped');

    // Sandbox test on main runs Prod Approval + Deploy to Production only
    const prodRun = await executeLocalSandbox(
      'mb3-prod-run',
      mbTpl.graph,
      compiled.stagesOrder,
      false,
      new AbortController().signal,
      { onLog: () => undefined, onStagesUpdate: () => undefined },
      { branch: 'main' }
    );
    expect(prodRun.status).toBe('success');
    expect(prodRun.stages.find((s) => s.name === 'Deploy to Dev')?.status).toBe('skipped');
    expect(prodRun.stages.find((s) => s.name === 'Deploy to QA')?.status).toBe('skipped');
    expect(prodRun.stages.find((s) => s.name === 'Production Approval')?.status).toBe('success');
    expect(prodRun.stages.find((s) => s.name === 'Deploy to Production')?.status).toBe('success');
  });

  it('compiles Stage Orchestrator Hub with circular sub-nodes into agent/env/creds/parallel & runs in sandbox', async () => {
    const hubTpl = PIPELINE_TEMPLATES.find((t) => t.id === 'n8n-orchestrator-quality-gate')!;
    expect(hubTpl).toBeDefined();

    const compiled = compilePipelineGraph(hubTpl.graph);
    expect(compiled.valid).toBe(true);
    expect(compiled.diagnostics.some((d) => d.code === 'DISCONNECTED_SUB_NODE')).toBe(false);
    expect(compiled.jenkinsfile).toContain("docker { image 'node:22-alpine' }");
    expect(compiled.jenkinsfile).toContain("TARGET_ENV = 'staging'");
    expect(compiled.jenkinsfile).toContain("CORS_ORIGIN = 'https://staging.cheybuild.dev'");
    expect(compiled.jenkinsfile).toContain("DEPLOY_CREDS = credentials('cheybuild-staging-creds')");
    expect(compiled.jenkinsfile).toContain('parallel {');
    expect(compiled.jenkinsfile).toContain("stage('Unit Tests')");
    expect(compiled.jenkinsfile).toContain("stage('Typecheck Lint')");
    expect(compiled.stagesOrder).toEqual([
      ['Checkout CheyBuild'],
      ['Unit Tests', 'Typecheck Lint'],
      ['Archive Dist'],
    ]);

    let hubLogs = '';
    const runRes = await executeLocalSandbox(
      'hub-subnodes-run',
      hubTpl.graph,
      compiled.stagesOrder,
      false,
      new AbortController().signal,
      {
        onLog: (c) => {
          hubLogs += c;
        },
        onStagesUpdate: () => undefined,
      }
    );
    expect(runRes.status).toBe('success');
    expect(runRes.stages.find((s) => s.name === 'Unit Tests')?.status).toBe('success');
    expect(runRes.stages.find((s) => s.name === 'Typecheck Lint')?.status).toBe('success');
    expect(hubLogs).toContain('Running cheybuild Vitest suite (staging)');
    expect(hubLogs).toContain("Bound 'cheybuild-staging-creds' to DEPLOY_CREDS (masked)");
  });
});
