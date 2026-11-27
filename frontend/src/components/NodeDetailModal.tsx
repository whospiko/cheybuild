import { Lightbulb, Play, Power, Terminal, X } from 'lucide-react';
import { BlockDefinition, PipelineNode, StageRunState } from '../types';
import { BlockIcon } from './BlockIcon';

interface NodeDetailModalProps {
  node: PipelineNode | null;
  definition: BlockDefinition | null;
  stageResult: StageRunState | null;
  testing: boolean;
  onUpdateNode: (
    nodeId: string,
    patch: Partial<
      Pick<
        PipelineNode,
        | 'label'
        | 'config'
        | 'disabled'
        | 'onError'
        | 'whenBranch'
        | 'whenEnv'
        | 'stageEnvironment'
        | 'credentialsId'
        | 'credentialsVar'
        | 'notes'
      >
    >
  ) => void;
  onTestNode: (nodeId: string) => void;
  onClose: () => void;
}

export function NodeDetailModal({
  node,
  definition,
  stageResult,
  testing,
  onUpdateNode,
  onTestNode,
  onClose,
}: NodeDetailModalProps) {
  if (!node || !definition) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="node-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="node-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="palette-icon" style={{ background: definition.color }}>
              <BlockIcon name={definition.icon} size={15} />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{node.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{definition.title}</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${node.disabled ? 'btn-primary' : ''}`}
              onClick={() => onUpdateNode(node.id, { disabled: !node.disabled })}
            >
              <Power size={12} /> {node.disabled ? 'Enable Step' : 'Disable Step'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-success"
              onClick={() => onTestNode(node.id)}
              disabled={testing}
            >
              <Play size={12} /> {testing ? 'Running...' : 'Test This Step'}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="node-modal-body">
          {/* Left pane: Parameters + Flow Settings (n8n style) */}
          <div className="node-modal-pane">
            <div className="tip-box" style={{ display: 'flex', gap: 8 }}>
              <Lightbulb size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>{definition.beginnerTip}</div>
            </div>

            <div className="field-group">
              <label className="field-label">Stage / Block Name</label>
              <input
                className="text-input w-full"
                value={node.label}
                onChange={(e) => onUpdateNode(node.id, { label: e.target.value })}
              />
            </div>

            {definition.fields.map((field) => {
              const val = node.config?.[field.key];
              const updateField = (nextValue: unknown) => {
                onUpdateNode(node.id, {
                  config: { ...node.config, [field.key]: nextValue },
                });
              };

              return (
                <div key={field.key} className="field-group">
                  {field.type === 'boolean' ? (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                        fontWeight: 600,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) => updateField(e.target.checked)}
                      />
                      {field.label}
                    </label>
                  ) : (
                    <>
                      <label className="field-label">
                        {field.label}
                        {field.required && <span style={{ color: 'var(--destructive)' }}> *</span>}
                      </label>
                      {field.type === 'select' ? (
                        <select
                          className="select-input w-full"
                          value={String(val ?? '')}
                          onChange={(e) => updateField(e.target.value)}
                        >
                          {field.options?.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'textarea' ? (
                        <textarea
                          className="textarea-input w-full"
                          rows={4}
                          placeholder={field.placeholder}
                          value={String(val ?? '')}
                          onChange={(e) => updateField(e.target.value)}
                        />
                      ) : field.type === 'number' ? (
                        <input
                          type="number"
                          className="text-input w-full"
                          min={0}
                          max={10}
                          value={Number(val ?? 0)}
                          onChange={(e) => updateField(Number(e.target.value))}
                        />
                      ) : (
                        <input
                          type="text"
                          className="text-input w-full"
                          placeholder={field.placeholder}
                          value={String(val ?? '')}
                          onChange={(e) => updateField(e.target.value)}
                        />
                      )}
                    </>
                  )}
                  <div className="field-help">{field.helpText}</div>
                </div>
              );
            })}

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '14px 0' }} />

            <div className="category-title">Flow Rules (n8n-Style Controls)</div>

            <div className="field-group">
              <label className="field-label">Only Run on Git Branch (Optional)</label>
              <input
                className="text-input w-full"
                placeholder="e.g. develop, release/*, main"
                value={node.whenBranch ?? ''}
                onChange={(e) => onUpdateNode(node.id, { whenBranch: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Only Run for TARGET_ENV Parameter (Optional)</label>
              <input
                className="text-input w-full"
                placeholder="e.g. dev, qa, staging, prod"
                value={node.whenEnv ?? ''}
                onChange={(e) => onUpdateNode(node.id, { whenEnv: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Stage Credentials ID (Isolated)</label>
              <input
                className="text-input w-full"
                placeholder="e.g. prod-server-creds"
                value={node.credentialsId ?? ''}
                onChange={(e) => onUpdateNode(node.id, { credentialsId: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">If This Step Fails</label>
              <select
                className="select-input w-full"
                value={node.onError ?? 'stop'}
                onChange={(e) =>
                  onUpdateNode(node.id, {
                    onError: e.target.value === 'continue' ? 'continue' : 'stop',
                  })
                }
              >
                <option value="stop">Stop Pipeline (Default)</option>
                <option value="continue">Continue Pipeline Anyway (catchError)</option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label">Notes</label>
              <input
                className="text-input w-full"
                placeholder="Optional reminder for teammates..."
                value={node.notes ?? ''}
                onChange={(e) => onUpdateNode(node.id, { notes: e.target.value })}
              />
            </div>
          </div>

          {/* Right pane: Last Run Output for this exact stage */}
          <div className="node-modal-output">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <Terminal size={14} /> Step Output &amp; Logs
              </div>
              {stageResult && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    className={`badge ${
                      stageResult.status === 'success'
                        ? 'badge-green'
                        : stageResult.status === 'failed'
                          ? 'badge-red'
                          : 'badge-blue'
                    }`}
                  >
                    {stageResult.status}
                  </span>
                  {stageResult.durationMs !== undefined && (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {(stageResult.durationMs / 1000).toFixed(2)}s
                    </span>
                  )}
                </div>
              )}
            </div>

            <pre className="console-logs" style={{ flex: 1, margin: 0 }}>
              {stageResult?.logs?.trim()
                ? stageResult.logs
                : 'No output captured for this block yet.\n\nClick "Test This Step" above (or Run Pipeline) to see live output here.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
