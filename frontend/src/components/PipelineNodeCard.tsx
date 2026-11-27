import { Handle, NodeProps, Position } from '@xyflow/react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  Plus,
  Power,
  SkipForward,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BlockDefinition, BlockType, StageRunState } from '../types';
import { BlockIcon } from './BlockIcon';

export interface PipelineFlowNodeData extends Record<string, unknown> {
  blockType: BlockType;
  label: string;
  config: Record<string, unknown>;
  disabled?: boolean;
  onError?: 'stop' | 'continue';
  whenBranch?: string;
  whenEnv?: string;
  stageEnvironment?: Array<{ key: string; value: string }>;
  credentialsId?: string;
  credentialsVar?: string;
  notes?: string;
  definition?: BlockDefinition;
  hasError?: boolean;
  stageStatus?: StageRunState['status'];
  stageDurationMs?: number;
  onDeleteNode: (id: string) => void;
  onDuplicateNode?: (id: string) => void;
  onToggleDisableNode?: (id: string) => void;
  onTestNode?: (id: string) => void;
  onQuickAddAfter?: (id: string, clientX: number, clientY: number) => void;
}

function summarizeConfig(type: BlockType, config: Record<string, unknown>): string {
  const s = (k: string, fb = '') => (typeof config[k] === 'string' ? (config[k] as string) : fb);
  switch (type) {
    case 'trigger_manual':
      return s('description', 'Click Run to start');
    case 'trigger_git_poll': {
      const bp = s('branchPattern', '').trim();
      const iv = s('interval', 'H/5 * * * *');
      return bp ? `${bp} · poll: ${iv}` : `poll: ${iv}`;
    }
    case 'trigger_cron':
      return `cron: ${s('cron', 'H 2 * * *')}`;
    case 'trigger_multibranch': {
      const br = s('branchIncludes', '*').trim() || '*';
      return `${br} ← ${s('repoUrl', 'SCM repo')}`;
    }
    case 'git_checkout':
      return `${s('branch', 'main')} ← ${s('repoUrl', 'repo')}`;
    case 'install_deps':
      return s('ecosystem', 'node-npm');
    case 'lint_code':
      return s('tool', 'npm-lint');
    case 'run_tests':
      return s('framework') === 'custom'
        ? s('customCommand', 'custom test')
        : s('framework', 'npm-test');
    case 'security_scan':
      return s('scanner', 'npm-audit');
    case 'build_docker':
      return `${s('imageName', 'app')}:${s('tag', 'latest')}`;
    case 'run_command':
      return s('command', 'echo ...');
    case 'approval_gate':
      return s('message', 'Approve?');
    case 'archive_artifacts':
      return s('pattern', 'dist/**');
    case 'notify_webhook':
      return s('message', 'Notify');
    case 'post_action':
      return `on ${s('condition', 'always')}`;
    default:
      return type;
  }
}

export function PipelineNodeCard({ id, data, selected }: NodeProps) {
  const nodeData = data as PipelineFlowNodeData;
  const def = nodeData.definition;
  const color = def?.color ?? 'var(--primary)';
  const summary = summarizeConfig(nodeData.blockType, nodeData.config ?? {});
  const triggerBranchLabel =
    nodeData.blockType === 'trigger_git_poll'
      ? typeof nodeData.config?.branchPattern === 'string'
        ? nodeData.config.branchPattern.trim()
        : ''
      : nodeData.blockType === 'trigger_multibranch'
        ? typeof nodeData.config?.branchIncludes === 'string'
          ? nodeData.config.branchIncludes.trim()
          : ''
        : '';

  const isTrigger = nodeData.blockType.startsWith('trigger_');
  const isPost = nodeData.blockType === 'post_action';

  return (
    <div
      className={`flow-node-card ${selected ? 'selected' : ''} ${
        nodeData.hasError ? 'has-error' : ''
      } ${nodeData.disabled ? 'is-disabled' : ''}`}
    >
      {/* n8n-style floating quick action toolbar on hover/selection */}
      <div className="node-quick-toolbar nodrag nopan">
        <button
          type="button"
          title="Test this step"
          onClick={(e) => {
            e.stopPropagation();
            nodeData.onTestNode?.(id);
          }}
        >
          <Play size={11} />
        </button>
        <button
          type="button"
          title={nodeData.disabled ? 'Enable block' : 'Disable (skip) block'}
          onClick={(e) => {
            e.stopPropagation();
            nodeData.onToggleDisableNode?.(id);
          }}
        >
          <Power size={11} />
        </button>
        <button
          type="button"
          title="Duplicate block"
          onClick={(e) => {
            e.stopPropagation();
            nodeData.onDuplicateNode?.(id);
          }}
        >
          <Copy size={11} />
        </button>
        <button
          type="button"
          title="Remove block"
          onClick={(e) => {
            e.stopPropagation();
            nodeData.onDeleteNode(id);
          }}
        >
          <Trash2 size={11} />
        </button>
      </div>

      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="jdd-handle jdd-handle-target"
          style={{ width: 14, height: 14, background: 'var(--primary)', border: '2px solid var(--card)' }}
        />
      )}

      <div className="flow-node-header">
        <div className="palette-icon" style={{ background: color, width: 28, height: 28 }}>
          <BlockIcon name={def?.icon ?? 'Terminal'} size={15} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 13,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {nodeData.label}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>
            {def?.title ?? nodeData.blockType}
          </div>
        </div>

        {nodeData.stageStatus === 'running' && (
          <Loader2 size={14} className="spin" style={{ color: 'var(--primary)' }} />
        )}
        {nodeData.stageStatus === 'success' && (
          <CheckCircle2 size={14} style={{ color: 'var(--success)' }} />
        )}
        {nodeData.stageStatus === 'failed' && <XCircle size={14} style={{ color: 'var(--danger)' }} />}
        {nodeData.stageStatus === 'skipped' && (
          <SkipForward size={13} style={{ color: 'var(--muted-foreground)' }} />
        )}
        {nodeData.hasError && !nodeData.stageStatus && !nodeData.disabled && (
          <AlertCircle size={14} style={{ color: 'var(--danger)' }} />
        )}
      </div>

      <div className="flow-node-body">
        <div className="flow-node-summary" title={summary}>
          {summary}
        </div>

        {(nodeData.disabled ||
          nodeData.whenBranch ||
          (triggerBranchLabel && triggerBranchLabel !== '*') ||
          nodeData.whenEnv ||
          nodeData.credentialsId ||
          (nodeData.stageEnvironment && nodeData.stageEnvironment.length > 0) ||
          nodeData.onError === 'continue' ||
          nodeData.stageDurationMs !== undefined) && (
          <div className="node-meta-pills">
            {nodeData.disabled && <span className="node-pill pill-muted">Disabled</span>}
            {triggerBranchLabel && triggerBranchLabel !== '*' && (
              <span className="node-pill pill-blue">branches: {triggerBranchLabel}</span>
            )}
            {nodeData.whenBranch && (
              <span className="node-pill pill-blue">branch: {nodeData.whenBranch}</span>
            )}
            {nodeData.whenEnv && (
              <span className="node-pill pill-blue">env: {nodeData.whenEnv}</span>
            )}
            {nodeData.credentialsId && (
              <span className="node-pill pill-amber">creds: {nodeData.credentialsId}</span>
            )}
            {nodeData.stageEnvironment && nodeData.stageEnvironment.length > 0 && (
              <span className="node-pill pill-muted">
                {nodeData.stageEnvironment[0].key}={nodeData.stageEnvironment[0].value}
              </span>
            )}
            {nodeData.onError === 'continue' && (
              <span className="node-pill pill-amber">continue on error</span>
            )}
            {nodeData.stageDurationMs !== undefined && (
              <span className="node-pill pill-green">
                {(nodeData.stageDurationMs / 1000).toFixed(2)}s
              </span>
            )}
          </div>
        )}
      </div>

      {!isPost && (
        <>
          <Handle
            type="source"
            position={Position.Right}
            className="jdd-handle jdd-handle-source"
            style={{ width: 14, height: 14, background: 'var(--success)', border: '2px solid var(--card)' }}
          />
          <button
            type="button"
            className="node-add-next-btn nodrag nopan"
            title="Add next block"
            onClick={(e) => {
              e.stopPropagation();
              nodeData.onQuickAddAfter?.(id, e.clientX, e.clientY);
            }}
          >
            <Plus size={11} />
          </button>
        </>
      )}
    </div>
  );
}
