import { PipelineEdge, PipelineGraph, PipelineNode } from '../types/pipeline.js';

/**
 * Imports an existing Declarative Jenkinsfile into a beginner-friendly
 * visual drag-and-drop PipelineGraph so users can transition from code to visual blocks.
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

  // Parse timeout
  const timeoutMatch = jenkinsfile.match(/timeout\s*\(\s*time:\s*(\d+)/);
  const timeoutMinutes = timeoutMatch ? Math.max(1, Number(timeoutMatch[1])) : 30;

  // Parse triggers
  const pollMatch = jenkinsfile.match(/pollSCM\s*\(\s*['"]([^'"]+)['"]\s*\)/);
  const cronMatch = jenkinsfile.match(/cron\s*\(\s*['"]([^'"]+)['"]\s*\)/);

  let xCursor = 60;
  const yCenter = 180;

  if (pollMatch) {
    nodes.push({
      id: 'imp-trigger',
      type: 'trigger_git_poll',
      label: 'On Code Change',
      position: { x: xCursor, y: yCenter },
      config: { interval: pollMatch[1] },
    });
    xCursor += 380;
  } else if (cronMatch) {
    nodes.push({
      id: 'imp-trigger',
      type: 'trigger_cron',
      label: 'Scheduled Timer',
      position: { x: xCursor, y: yCenter },
      config: { cron: cronMatch[1] },
    });
    xCursor += 380;
  } else {
    nodes.push({
      id: 'imp-trigger',
      type: 'trigger_manual',
      label: 'Manual Start',
      position: { x: xCursor, y: yCenter },
      config: { description: 'Imported from Jenkinsfile' },
    });
    xCursor += 380;
  }

  // Extract stages using balanced-brace scanning
  const stageRegex = /stage\s*\(\s*['"]([^'"]+)['"]\s*\)\s*\{/g;
  const extractedStages: Array<{ name: string; body: string }> = [];

  let match: RegExpExecArray | null;
  while ((match = stageRegex.exec(jenkinsfile)) !== null) {
    const stageName = match[1];
    let depth = 1;
    let idx = match.index + match[0].length;
    const bodyStart = idx;
    while (idx < jenkinsfile.length && depth > 0) {
      if (jenkinsfile[idx] === '{') depth += 1;
      else if (jenkinsfile[idx] === '}') depth -= 1;
      idx += 1;
    }
    const body = jenkinsfile.slice(bodyStart, Math.max(bodyStart, idx - 1));
    // Skip outer wrapper stages that only contain `parallel {`
    if (!/^\s*parallel\s*\{/.test(body)) {
      extractedStages.push({ name: stageName, body });
    }
  }

  for (let i = 0; i < extractedStages.length; i += 1) {
    const st = extractedStages[i];
    const id = `imp-stage-${i + 1}`;
    const mapped = inferBlockFromStageBody(st.name, st.body);
    nodes.push({
      id,
      type: mapped.type,
      label: st.name,
      position: { x: xCursor, y: yCenter },
      config: mapped.config,
    });
    xCursor += 380;
  }

  // Fallback if no stages matched
  if (extractedStages.length === 0) {
    nodes.push({
      id: 'imp-stage-1',
      type: 'run_command',
      label: 'Imported Step',
      position: { x: xCursor, y: yCenter },
      config: { command: 'echo "Imported Jenkinsfile"', workingDir: '.' },
    });
  }

  // Connect nodes sequentially
  for (let i = 0; i < nodes.length - 1; i += 1) {
    edges.push({
      id: `imp-edge-${i + 1}`,
      source: nodes[i].id,
      target: nodes[i + 1].id,
    });
  }

  return {
    version: '1.0',
    settings: {
      agent,
      environment: [],
      timeoutMinutes,
      disableConcurrentBuilds: jenkinsfile.includes('disableConcurrentBuilds'),
      cleanWorkspaceBeforeBuild: jenkinsfile.includes('cleanWs()'),
    },
    nodes,
    edges,
  };
}

function inferBlockFromStageBody(
  name: string,
  body: string
): { type: PipelineNode['type']; config: Record<string, unknown> } {
  const gitSimple = body.match(/git\s+branch:\s*['"]([^'"]+)['"]\s*,\s*url:\s*['"]([^'"]+)['"]/);
  if (gitSimple) {
    return {
      type: 'git_checkout',
      config: { branch: gitSimple[1], repoUrl: gitSimple[2], shallowClone: false },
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
    };
  }

  const shSingle = body.match(/sh\s+['"]([^'"]+)['"]/);
  if (shSingle) {
    const cmd = shSingle[1];
    if (cmd.includes('npm test') || cmd === 'pytest' || cmd === 'mvn test') {
      const framework =
        cmd === 'pytest' ? 'python-pytest' : cmd === 'mvn test' ? 'java-maven' : 'npm-test';
      return {
        type: 'run_tests',
        config: { framework, customCommand: '', retryCount: 0 },
      };
    }
    if (cmd.includes('docker build')) {
      return {
        type: 'build_docker',
        config: { imageName: 'my-app', tag: 'latest', dockerfile: 'Dockerfile', pushToRegistry: false },
      };
    }
    return {
      type: 'run_command',
      config: { command: cmd, workingDir: '.' },
    };
  }

  const echoMatch = body.match(/echo\s+['"]([^'"]+)['"]/);
  return {
    type: 'run_command',
    config: {
      command: echoMatch ? `echo "${echoMatch[1]}"` : `echo "Running ${name}"`,
      workingDir: '.',
    },
  };
}
