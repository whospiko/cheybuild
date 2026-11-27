import { describe, expect, it } from 'vitest';
import { PIPELINE_TEMPLATES } from '../src/catalog/templates.js';
import { compilePipelineGraph } from '../src/compiler/jenkinsfileCompiler.js';
import { parseJenkinsfileToGraph } from '../src/compiler/jenkinsfileParser.js';
import { PipelineGraph } from '../src/types/pipeline.js';

describe('Jenkinsfile Compiler & Reverse Parser', () => {
  it('compiles all starter templates into valid Jenkinsfiles and WorkflowJob XML', () => {
    for (const tpl of PIPELINE_TEMPLATES) {
      const compiled = compilePipelineGraph(tpl.graph);
      expect(compiled.valid, `Template ${tpl.id} should be valid`).toBe(true);
      expect(compiled.jenkinsfile).toContain('pipeline {');
      expect(compiled.jenkinsfile).toContain('stages {');
      expect(compiled.jobConfigXml).toContain('<flow-definition plugin="workflow-job">');
      expect(compiled.jobConfigXml).toContain('<sandbox>true</sandbox>');
    }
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
});
