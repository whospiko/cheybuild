import { Handle, NodeProps, Position } from '@xyflow/react';
import { AlertCircle, CheckCircle2, Loader2, Trash2, XCircle } from 'lucide-react';
import { BlockDefinition, BlockType, StageRunState } from '../types';
import { BlockIcon } from './BlockIcon';

export interface PipelineFlowNodeData extends Record<string, unknown> {
  blockType: BlockType;
  label: string;
  config: Record<string, unknown>;
  definition?: BlockDefinition;
  hasError?: boolean;
  stageStatus?: StageRunState['status'];
  onDeleteNode: (id: string) => void;
}

function summarizeConfig(type: BlockType, config: Record<string, unknown>): string {
  const s = (k: string, fb = '') => (typeof config[k] === 'string' ? (config[k] as string) : fb);
  switch (type) {
    case 'trigger_manual':
      return s('description', 'Click Run to start');
    case 'trigger_git_poll':
      return `poll: ${s('interval', 'H/5 * * * *')}`;
    case 'trigger_cron':
      return `cron: ${s('cron', 'H 2 * * *')}`;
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
  const color = def?.color ?? '#3b82f6';
  const summary = summarizeConfig(nodeData.blockType, nodeData.config ?? {});

  const isTrigger = nodeData.blockType.startsWith('trigger_');
  const isPost = nodeData.blockType === 'post_action';

  return (
    <div
      className={`flow-node-card ${selected ? 'selected' : ''} ${
        nodeData.hasError ? 'has-error' : ''
      }`}
    >
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          style={{ width: 10, height: 10, background: '#60a5fa', border: '2px solid #0f172a' }}
        />
      )}

      <div className="flow-node-header">
        <div className="palette-icon" style={{ background: color, width: 24, height: 24 }}>
          <BlockIcon name={def?.icon ?? 'Terminal'} size={13} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontWeight: 600,
              fontSize: 12,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {nodeData.label}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>{def?.title ?? nodeData.blockType}</div>
        </div>

        {nodeData.stageStatus === 'running' && (
          <Loader2 size={14} className="spin" style={{ color: '#60a5fa' }} />
        )}
        {nodeData.stageStatus === 'success' && (
          <CheckCircle2 size={14} style={{ color: '#10b981' }} />
        )}
        {nodeData.stageStatus === 'failed' && <XCircle size={14} style={{ color: '#ef4444' }} />}
        {nodeData.hasError && !nodeData.stageStatus && (
          <AlertCircle size={14} style={{ color: '#ef4444' }} />
        )}

        <button
          type="button"
          title="Remove block"
          onClick={(e) => {
            e.stopPropagation();
            nodeData.onDeleteNode(id);
          }}
          style={{
            background: 'transparent',
            border: 'none',
            color: '#64748b',
            cursor: 'pointer',
            padding: 2,
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="flow-node-body">
        <div className="flow-node-summary" title={summary}>
          {summary}
        </div>
      </div>

      {!isPost && (
        <Handle
          type="source"
          position={Position.Right}
          style={{ width: 10, height: 10, background: '#34d399', border: '2px solid #0f172a' }}
        />
      )}
    </div>
  );
}
