import { PipelineEdge, PipelineGraph, PipelineNode } from '../types/pipeline.js';

interface ParsedBlock {
  body: string;
  endIndex: number;
}

/**
 * Extracts a balanced `{ ... }` block given the index immediately after the opening brace.
 */
function extractBalancedBlock(source: string, bodyStart: number): ParsedBlock {
  let depth = 1;
  let idx = bodyStart;
  while (idx < source.length && depth > 0) {
    if (source[idx] === '{') depth += 1;
    else if (source[idx] === '}') depth -= 1;
    idx += 1;
  }
  return {
    body: source.slice(bodyStart, Math.max(bodyStart, idx - 1)),
    endIndex: idx,
  };
}

/**
 * Finds the first block matching `headerRegex` (which must end cleanly at `{`) and returns its balanced body.
 */
function findNamedBlock(source: string, headerRegex: RegExp): ParsedBlock | null {
  const flags = headerRegex.flags.replace('g', '');
  const match = new RegExp(headerRegex.source, flags).exec(source);
  if (!match) return null;
  return extractBalancedBlock(source, match.index + match[0].length);
}

/**
 * Extracts top-level `stage('Name') { ... }` entries inside a container body without descending into nested stages.
 */
function extractTopLevelStages(containerBody: string): Array<{ name: string; body: string }> {
  const stages: Array<{ name: string; body: string }> = [];
  const stageHeader = /stage\s*\(\s*['"]([^'"]+)['"]\s*\)\s*\{/g;
  let pos = 0;

  while (pos < containerBody.length) {
    stageHeader.lastIndex = pos;
    const match = stageHeader.exec(containerBody);
    if (!match) break;

    const block = extractBalancedBlock(containerBody, match.index + match[0].length);
    stages.push({ name: match[1], body: block.body });
    pos = block.endIndex;
  }

  return stages;
}

/**
 * Parses `steps { ... }` directives into ordered shell/echo lines so multi-step stages round-trip intact.
 */
function extractOrderedSteps(body: string): string[] {
  const stepsBlock = findNamedBlock(body, /\bsteps\s*\{/);
  const source = stepsBlock ? stepsBlock.body : body;
  const cmds: string[] = [];

  // Match echo '...' / "..." or sh '...' / "..." / sh '''...''' in source order
  const stepRegex =
    /\bsh\s+'''([\s\S]*?)'''|\bsh\s+(['"])([^\n\r]*?)\2|\becho\s+(['"])([^\n\r]*?)\4/g;
  let m: RegExpExecArray | null;
  while ((m = stepRegex.exec(source)) !== null) {
    if (m[1] !== undefined) {
      cmds.push(m[1].trim());
    } else if (m[3] !== undefined) {
      cmds.push(m[3].trim());
    } else if (m[5] !== undefined) {
      const escaped = m[5].replace(/"/g, '\\"');
      cmds.push(`echo "${escaped}"`);
    }
  }

  return cmds;
}

/**
 * Extracts key/value pairs and optional `credentials('id')` bindings inside an `environment { ... }` block.
 */
function parseEnvironmentEntries(envBody: string): {
  vars: Array<{ key: string; value: string }>;
  credentialsVar?: string;
  credentialsId?: string;
} {
  const vars: Array<{ key: string; value: string }> = [];
  let credentialsVar: string | undefined;
  let credentialsId: string | undefined;

  const lines = envBody.split(/\r?\n/);
  for (const rawLine of lines) {
    const clean = rawLine.replace(/\/\/.*$/, '').trim();
    if (!clean) continue;
    const credMatch = clean.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*credentials\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (credMatch) {
      credentialsVar = credMatch[1];
      credentialsId = credMatch[2];
      continue;
    }
    const kvMatch = clean.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(['"])(.*?)\2/);
    if (kvMatch) {
      vars.push({ key: kvMatch[1], value: kvMatch[3] });
    }
  }

  return { vars, credentialsVar, credentialsId };
}

/**
 * Maps a parsed Jenkinsfile stage body into the closest CheyBuild visual block & config.
 */
function inferBlockFromStageBody(
  name: string,
  body: string
): {
  type: PipelineNode['type'];
  config: Record<string, unknown>;
  whenBranch?: string;
  whenEnv?: string;
  stageEnvironment?: Array<{ key: string; value: string }>;
  credentialsId?: string;
  credentialsVar?: string;
  onError?: 'stop' | 'continue';
} {
  const whenBlock = findNamedBlock(body, /\bwhen\s*\{/);
  const whenSource = whenBlock ? whenBlock.body : body;
  const whenMatch = whenSource.match(/\bbranch\s+['"]([^'"]+)['"]/);
  const whenBranch = whenMatch ? whenMatch[1] : undefined;
  const envMatch = whenSource.match(/params\.TARGET_ENV\s*==\s*['"]([^'"]+)['"]/);
  const whenEnv = envMatch ? envMatch[1] : undefined;

  const stageEnvBlock = findNamedBlock(body, /\benvironment\s*\{/);
  const parsedStageEnv = stageEnvBlock ? parseEnvironmentEntries(stageEnvBlock.body) : null;
  const stageEnvironment = parsedStageEnv && parsedStageEnv.vars.length > 0 ? parsedStageEnv.vars : undefined;
  const credentialsId = parsedStageEnv?.credentialsId;
  const credentialsVar = parsedStageEnv?.credentialsVar;

  const onError: 'stop' | 'continue' | undefined = body.includes('catchError(')
    ? 'continue'
    : undefined;

  const commonFields = {
    whenBranch,
    whenEnv,
    stageEnvironment,
    credentialsId,
    credentialsVar,
    onError,
  };

  const gitSimple = body.match(/git\s+branch:\s*['"]([^'"]+)['"]\s*,\s*url:\s*['"]([^'"]+)['"]/);
  if (gitSimple) {
    return {
      type: 'git_checkout',
      config: { branch: gitSimple[1], repoUrl: gitSimple[2], shallowClone: false },
      ...commonFields,
    };
  }

  const gitScmUrl = body.match(/userRemoteConfigs:\s*\[\[\s*url:\s*['"]([^'"]+)['"]/);
  if (gitScmUrl) {
    const branchMatch = body.match(/branches:\s*\[\[\s*name:\s*['"]\*?\/?([^'"]+)['"]/);
    return {
      type: 'git_checkout',
      config: {
        repoUrl: gitScmUrl[1],
        branch: branchMatch ? branchMatch[1] : 'main',
        shallowClone: body.includes('shallow: true'),
      },
      ...commonFields,
    };
  }

  const inputMatch = body.match(/input\s+message:\s*['"]([^'"]+)['"]/);
  if (inputMatch) {
    const okMatch = body.match(/ok:\s*['"]([^'"]+)['"]/);
    return {
      type: 'approval_gate',
      config: {
        message: inputMatch[1],
        okLabel: okMatch ? okMatch[1] : 'Approve',
      },
      ...commonFields,
    };
  }

  const archiveMatch = body.match(/archiveArtifacts\s+artifacts:\s*['"]([^'"]+)['"]/);
  if (archiveMatch) {
    return {
      type: 'archive_artifacts',
      config: {
        pattern: archiveMatch[1],
        allowEmpty: body.includes('allowEmptyArchive: true'),
      },
      ...commonFields,
    };
  }

  const steps = extractOrderedSteps(body);
  if (steps.length === 1) {
    const cmd = steps[0];
    if (cmd === 'npm test' || cmd === 'pytest' || cmd === 'mvn test' || cmd === 'go test ./...') {
      const framework =
        cmd === 'pytest'
          ? 'python-pytest'
          : cmd === 'mvn test'
            ? 'java-maven'
            : cmd === 'go test ./...'
              ? 'go-test'
              : 'npm-test';
      return {
        type: 'run_tests',
        config: { framework, customCommand: '', retryCount: 0 },
        ...commonFields,
      };
    }
    if (cmd === 'npm run lint' || cmd === 'ruff check .') {
      return {
        type: 'lint_code',
        config: { tool: cmd === 'ruff check .' ? 'python-ruff' : 'npm-lint', failOnError: true },
        ...commonFields,
      };
    }
    if (cmd.includes('docker build')) {
      return {
        type: 'build_docker',
        config: { imageName: 'my-app', tag: 'latest', dockerfile: 'Dockerfile', pushToRegistry: false },
        ...commonFields,
      };
    }
    return {
      type: 'run_command',
      config: { command: cmd, workingDir: '.' },
      ...commonFields,
    };
  }

  if (steps.length > 1) {
    return {
      type: 'run_command',
      config: { command: steps.join('\n'), workingDir: '.' },
      ...commonFields,
    };
  }

  return {
    type: 'run_command',
    config: { command: `echo "Running ${name}"`, workingDir: '.' },
    ...commonFields,
  };
}

/**
 * Imports an existing Declarative Jenkinsfile (sequential stages, parallel branches with optional
 * failFast, and post blocks) into a visual drag-and-drop PipelineGraph.
 */
export function parseJenkinsfileToGraph(jenkinsfile: string): PipelineGraph {
  const nodes: PipelineNode[] = [];
  const edges: PipelineEdge[] = [];

  // Parse agent
  let agent: PipelineGraph['settings']['agent'] = { type: 'any' };
  const dockerMatch = jenkinsfile.match(/docker\s*\{\s*image\s+['"]([^'"]+)['"]/);
  const labelMatch = jenkinsfile.match(/agent\s*\{\s*label\s+['"]([^'"]+)['"]/);
  if (dockerMatch) {
    agent = { type: 'docker', dockerImage: dockerMatch[1] };
  } else if (labelMatch) {
    agent = { type: 'label', label: labelMatch[1] };
  }

  const timeoutMatch = jenkinsfile.match(/timeout\s*\(\s*time:\s*(\d+)/);
  const timeoutMinutes = timeoutMatch ? Math.max(1, Number(timeoutMatch[1])) : 30;
  const parallelFailFast =
    /\bfailFast\s*:?\s*true\b/.test(jenkinsfile) ||
    /parallelsAlwaysFailFast\s*\(\s*\)/.test(jenkinsfile);

  // Parse triggers
  const pollMatch = jenkinsfile.match(/pollSCM\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  const cronMatch = jenkinsfile.match(/cron\s*\(\s*['"]([^'"]+)['"]\s*\)/);

  let xCursor = 60;
  const yCenter = 200;

  let triggerNode: PipelineNode;
  if (pollMatch) {
    triggerNode = {
      id: 'imp-trigger',
      type: 'trigger_git_poll',
      label: 'On Code Change',
      position: { x: xCursor, y: yCenter },
      config: { interval: pollMatch[1] },
    };
  } else if (cronMatch) {
    triggerNode = {
      id: 'imp-trigger',
      type: 'trigger_cron',
      label: 'Scheduled Timer',
      position: { x: xCursor, y: yCenter },
      config: { cron: cronMatch[1] },
    };
  } else {
    triggerNode = {
      id: 'imp-trigger',
      type: 'trigger_manual',
      label: 'Manual Start',
      position: { x: xCursor, y: yCenter },
      config: { description: 'Imported from Jenkinsfile' },
    };
  }
  nodes.push(triggerNode);
  xCursor += 380;

  // Extract top-level parameters (choice for TARGET_ENV) & pipeline-level environment BEFORE stages
  const stagesHeaderMatch = /\bstages\s*\{/.exec(jenkinsfile);
  const preambleSource = stagesHeaderMatch
    ? jenkinsfile.slice(0, stagesHeaderMatch.index)
    : jenkinsfile;
  const globalEnvBlock = findNamedBlock(preambleSource, /\benvironment\s*\{/);
  const globalEnvironment = globalEnvBlock ? parseEnvironmentEntries(globalEnvBlock.body).vars : [];

  const paramsBlock = findNamedBlock(preambleSource, /\bparameters\s*\{/);
  let deploymentEnvironments: string[] | undefined;
  if (paramsBlock) {
    const choiceMatch = paramsBlock.body.match(
      /choice\s*\([^)]*choices:\s*\[([^\]]+)\]/
    );
    if (choiceMatch) {
      deploymentEnvironments = Array.from(choiceMatch[1].matchAll(/['"]([^'"]+)['"]/g)).map(
        (m) => m[1]
      );
    }
  }

  // Extract stages { ... } separately from post { ... }
  const stagesSection = findNamedBlock(jenkinsfile, /\bstages\s*\{/);
  const topStages = extractTopLevelStages(stagesSection ? stagesSection.body : jenkinsfile);

  const stageWaves: PipelineNode[][] = [];
  let stageCounter = 0;

  for (const topStage of topStages) {
    const parallelBlock = findNamedBlock(
      topStage.body,
      /\bparallel(?:\s+failFast:\s*true)?\s*\{/
    );
    const branchStages = parallelBlock ? extractTopLevelStages(parallelBlock.body) : [];

    if (branchStages.length > 0) {
      const waveNodes: PipelineNode[] = [];
      const count = branchStages.length;
      for (let j = 0; j < count; j += 1) {
        const st = branchStages[j];
        stageCounter += 1;
        const mapped = inferBlockFromStageBody(st.name, st.body);
        const yOffset = (j - (count - 1) / 2) * 150;
        const node: PipelineNode = {
          id: `imp-stage-${stageCounter}`,
          type: mapped.type,
          label: st.name,
          position: { x: xCursor, y: yCenter + yOffset },
          config: mapped.config,
          whenBranch: mapped.whenBranch,
          whenEnv: mapped.whenEnv,
          stageEnvironment: mapped.stageEnvironment,
          credentialsId: mapped.credentialsId,
          credentialsVar: mapped.credentialsVar,
          onError: mapped.onError,
        };
        nodes.push(node);
        waveNodes.push(node);
      }
      stageWaves.push(waveNodes);
    } else {
      stageCounter += 1;
      const mapped = inferBlockFromStageBody(topStage.name, topStage.body);
      const node: PipelineNode = {
        id: `imp-stage-${stageCounter}`,
        type: mapped.type,
        label: topStage.name,
        position: { x: xCursor, y: yCenter },
        config: mapped.config,
        whenBranch: mapped.whenBranch,
        whenEnv: mapped.whenEnv,
        stageEnvironment: mapped.stageEnvironment,
        credentialsId: mapped.credentialsId,
        credentialsVar: mapped.credentialsVar,
        onError: mapped.onError,
      };
      nodes.push(node);
      stageWaves.push([node]);
    }
    xCursor += 380;
  }

  // Fallback if no stages matched
  if (stageWaves.length === 0) {
    const fallbackNode: PipelineNode = {
      id: 'imp-stage-1',
      type: 'run_command',
      label: 'Imported Step',
      position: { x: xCursor, y: yCenter },
      config: { command: 'echo "Imported Jenkinsfile"', workingDir: '.' },
    };
    nodes.push(fallbackNode);
    stageWaves.push([fallbackNode]);
    xCursor += 380;
  }

  // Parse post { always / success / failure { ... } }
  const postSection = findNamedBlock(jenkinsfile, /\bpost\s*\{/);
  const postWave: PipelineNode[] = [];
  if (postSection) {
    const conds: Array<'always' | 'success' | 'failure'> = ['always', 'success', 'failure'];
    const foundPosts: Array<{ cond: 'always' | 'success' | 'failure'; body: string }> = [];
    for (const cond of conds) {
      const condBlock = findNamedBlock(postSection.body, new RegExp(`\\b${cond}\\s*\\{`));
      if (condBlock) foundPosts.push({ cond, body: condBlock.body });
    }
    foundPosts.forEach((p, idx) => {
      const echoMatches = Array.from(p.body.matchAll(/\becho\s+['"]([^'"]+)['"]/g)).map((m) => m[1]);
      const yOffset = (idx - (foundPosts.length - 1) / 2) * 150;
      const postNode: PipelineNode = {
        id: `imp-post-${idx + 1}`,
        type: 'post_action',
        label:
          p.cond === 'always'
            ? 'Always Cleanup'
            : p.cond === 'success'
              ? 'On Success'
              : 'On Failure',
        position: { x: xCursor, y: yCenter + yOffset },
        config: {
          condition: p.cond,
          cleanWorkspace: p.body.includes('cleanWs()'),
          message: echoMatches.join(' | ') || `Post action (${p.cond})`,
        },
      };
      nodes.push(postNode);
      postWave.push(postNode);
    });
  }

  // Connect trigger -> wave 1 -> wave 2 -> ... -> post wave
  const allWaves: PipelineNode[][] = [[triggerNode], ...stageWaves];
  if (postWave.length > 0) allWaves.push(postWave);

  let edgeIdx = 0;
  for (let w = 0; w < allWaves.length - 1; w += 1) {
    for (const src of allWaves[w]) {
      for (const tgt of allWaves[w + 1]) {
        edgeIdx += 1;
        edges.push({
          id: `imp-edge-${edgeIdx}`,
          source: src.id,
          target: tgt.id,
        });
      }
    }
  }

  return {
    version: '1.0',
    settings: {
      agent,
      environment: globalEnvironment,
      timeoutMinutes,
      disableConcurrentBuilds: jenkinsfile.includes('disableConcurrentBuilds'),
      cleanWorkspaceBeforeBuild:
        preambleSource.includes('cleanWs()') ||
        (stagesSection?.body.includes('cleanWs()') ?? false),
      parallelFailFast,
      deploymentEnvironments,
    },
    nodes,
    edges,
  };
}
