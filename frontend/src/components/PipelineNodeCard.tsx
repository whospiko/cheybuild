import { Handle, NodeProps, Position } from '@xyflow/react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  GitBranch,
  KeyRound,
  Loader2,
  Play,
  Plus,
  Power,
  RotateCcw,
  SkipForward,
  Trash2,
  XCircle,
  Zap,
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

/**
 * Returns a single concise sub-label (branch/env/condition) so nodes stay uncluttered like n8n.
 */
function getCompactSubLabel(nodeData: PipelineFlowNodeData): string {
  const cfg = nodeData.config ?? {};
  const str = (k: string) => (typeof cfg[k] === 'string' ? (cfg[k] as string).trim() : '');

  if (nodeData.blockType === 'trigger_multibranch') {
    const inc = str('branchIncludes');
    return inc && inc !== '*' ? inc : 'all branches';
  }
  if (nodeData.blockType === 'trigger_git_poll') {
    return str('branchPattern') || str('interval') || 'git poll';
  }
  if (nodeData.blockType === 'trigger_cron') {
    return str('cron') || 'schedule';
  }
  if (nodeData.blockType === 'post_action') {
    return `on ${str('condition') || 'always'}`;
  }
  if (nodeData.whenBranch?.trim()) return nodeData.whenBranch.trim();
  if (nodeData.whenEnv?.trim()) return `env: ${nodeData.whenEnv.trim()}`;
  const targetEnvPair = nodeData.stageEnvironment?.find((e) => e.key === 'TARGET_ENV');
  if (targetEnvPair?.value) return targetEnvPair.value;
  return '';
}

export function PipelineNodeCard({ id, data, selected }: NodeProps) {
  const nodeData = data as PipelineFlowNodeData;
  const def = nodeData.definition;
  const color = def?.color ?? 'var(--primary)';
  const subLabel = getCompactSubLabel(nodeData);

  const isTrigger = nodeData.blockType.startsWith('trigger_');
  const isPost = nodeData.blockType === 'post_action';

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

  const branchBadge = nodeData.whenBranch?.trim() || (triggerBranchLabel !== '*' ? triggerBranchLabel : '');
  const hasCreds = Boolean(nodeData.credentialsId?.trim());
  const hasContinueOnError = nodeData.onError === 'continue';

  return (
    <div
      className={`flow-node-card n8n-node-tile ${isTrigger ? 'is-trigger' : ''} ${
        selected ? 'selected' : ''
      } ${nodeData.hasError ? 'has-error' : ''} ${nodeData.disabled ? 'is-disabled' : ''}`}
      title={`${nodeData.label}${def ? ` — ${def.title}` : ''}`}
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
          style={{ width: 13, height: 13, background: 'var(--primary)', border: '2px solid var(--card)' }}
        />
      )}

      {/* Corner Top-Left Indicator: Trigger Zap */}
      {isTrigger && (
        <span className="n8n-corner-badge n8n-corner-tl" title="Pipeline Trigger">
          <Zap size={11} fill="currentColor" />
        </span>
      )}

      {/* Corner Top-Right Indicator: Execution / Validation Status */}
      {(nodeData.stageStatus || (nodeData.hasError && !nodeData.disabled)) && (
        <span className="n8n-corner-badge n8n-corner-tr">
          {nodeData.stageStatus === 'running' && (
            <Loader2 size={13} className="spin" style={{ color: 'var(--primary)' }} />
          )}
          {nodeData.stageStatus === 'success' && (
            <CheckCircle2 size={13} style={{ color: 'var(--success)' }} />
          )}
          {nodeData.stageStatus === 'failed' && (
            <XCircle size={13} style={{ color: 'var(--danger)' }} />
          )}
          {nodeData.stageStatus === 'skipped' && (
            <SkipForward size={12} style={{ color: 'var(--muted-foreground)' }} />
          )}
          {nodeData.hasError && !nodeData.stageStatus && !nodeData.disabled && (
            <AlertCircle size={13} style={{ color: 'var(--danger)' }} />
          )}
        </span>
      )}

      {/* Center Hero Icon */}
      <div
        className="n8n-hero-icon-wrap"
        style={{
          color,
          background: `color-mix(in oklch, ${color} 15%, transparent)`,
          borderColor: `color-mix(in oklch, ${color} 32%, transparent)`,
        }}
      >
        <BlockIcon name={def?.icon ?? 'Terminal'} size={30} />
      </div>

      {/* Bottom Corner Micro-Icons (branch, credentials, continue-on-error, duration) */}
      {(branchBadge || hasCreds || hasContinueOnError || nodeData.stageDurationMs !== undefined) && (
        <div className="n8n-micro-badges">
          {branchBadge && (
            <span className="n8n-micro-icon n8n-micro-blue" title={`Branch: ${branchBadge}`}>
              <GitBranch size={10} />
            </span>
          )}
          {hasCreds && (
            <span
              className="n8n-micro-icon n8n-micro-amber"
              title={`Credentials: ${nodeData.credentialsId}`}
            >
              <KeyRound size={10} />
            </span>
          )}
          {hasContinueOnError && (
            <span className="n8n-micro-icon n8n-micro-amber" title="Continue pipeline on error">
              <RotateCcw size={10} />
            </span>
          )}
          {nodeData.stageDurationMs !== undefined && (
            <span className="n8n-micro-time" title="Stage duration">
              {(nodeData.stageDurationMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      )}

      {/* Minimal External Caption Below Tile (does not shift handles!) */}
      <div className="n8n-node-caption">
        <div className="n8n-node-title">{nodeData.label}</div>
        {subLabel && <div className="n8n-node-sub">{subLabel}</div>}
      </div>

      {!isPost && (
        <>
          <Handle
            type="source"
            position={Position.Right}
            className="jdd-handle jdd-handle-source"
            style={{ width: 13, height: 13, background: 'var(--success)', border: '2px solid var(--card)' }}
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
