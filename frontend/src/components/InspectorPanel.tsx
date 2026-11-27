import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Lightbulb,
  Maximize2,
  Play,
  Plus,
  Power,
  Settings,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  BlockDefinition,
  CompiledPipeline,
  PipelineNode,
  PipelineSettings,
  StageRunState,
} from '../types';
import { BlockIcon } from './BlockIcon';

export type InspectorTab = 'block' | 'settings' | 'code';

interface InspectorPanelProps {
  open: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;
  selectedNode: PipelineNode | null;
  blockDefinition: BlockDefinition | null;
  stageResult: StageRunState | null;
  testingNode: boolean;
  settings: PipelineSettings;
  compiled: CompiledPipeline | null;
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
  onOpenNodeModal: (nodeId: string) => void;
  onUpdateSettings: (next: PipelineSettings) => void;
  onSelectNode: (nodeId: string) => void;
}

export function InspectorPanel({
  open,
  activeTab,
  onTabChange,
  onClose,
  selectedNode,
  blockDefinition,
  stageResult,
  testingNode,
  settings,
  compiled,
  onUpdateNode,
  onTestNode,
  onOpenNodeModal,
  onUpdateSettings,
  onSelectNode,
}: InspectorPanelProps) {
  const tab = activeTab;
  const setTab = onTabChange;
  const [codeView, setCodeView] = useState<'jenkinsfile' | 'xml'>('jenkinsfile');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!compiled) return;
    const text = codeView === 'jenkinsfile' ? compiled.jenkinsfile : compiled.jobConfigXml;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!compiled) return;
    const text = codeView === 'jenkinsfile' ? compiled.jenkinsfile : compiled.jobConfigXml;
    const filename = codeView === 'jenkinsfile' ? 'Jenkinsfile' : 'config.xml';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const errorCount = compiled?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;

  return (
    <aside className={`inspector-drawer ${open ? 'open' : ''}`} aria-hidden={!open}>
      <div className="drawer-top-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          {tab === 'block' && blockDefinition ? (
            <>
              <div
                className="palette-icon"
                style={{ background: blockDefinition.color, width: 32, height: 32 }}
              >
                <BlockIcon name={blockDefinition.icon} size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="drawer-title">
                  {selectedNode?.label || blockDefinition.title}
                </div>
                <div className="drawer-subtitle">{blockDefinition.title}</div>
              </div>
            </>
          ) : (
            <div>
              <div className="drawer-title">
                {tab === 'settings'
                  ? 'Pipeline Settings'
                  : tab === 'code'
                    ? 'Generated Jenkinsfile & XML'
                    : 'Step Inspector'}
              </div>
              <div className="drawer-subtitle">
                {tab === 'settings'
                  ? 'Configure agent, timeout, and environment'
                  : tab === 'code'
                    ? 'Live compiled Jenkins Core output'
                    : 'Click any block on the canvas to edit'}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          title="Close Panel (Click empty canvas)"
          aria-label="Close Inspector"
        >
          <X size={16} />
        </button>
      </div>

      <div className="tab-bar">
        <button
          type="button"
          className={`tab-btn ${tab === 'block' ? 'active' : ''}`}
          onClick={() => setTab('block')}
        >
          <Sliders size={14} /> Block
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => setTab('settings')}
        >
          <Settings size={14} /> Pipeline
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'code' ? 'active' : ''}`}
          onClick={() => setTab('code')}
        >
          <Code2 size={14} /> Jenkinsfile
          {errorCount > 0 && <span className="badge badge-red">{errorCount}</span>}
        </button>
      </div>

      <div className="panel-scroll panel-scroll-spacious">
        {tab === 'block' && (
          <>
            {!selectedNode || !blockDefinition ? (
              <div className="empty-state-box">
                Click any block on the canvas to configure its parameters, branch rules, and test it
                in isolation.
              </div>
            ) : (
              <div className="inspector-sections">
                {/* Action Bar */}
                <div className="inspector-action-bar">
                  <button
                    type="button"
                    className="btn btn-lg inspector-action-btn"
                    onClick={() =>
                      onUpdateNode(selectedNode.id, { disabled: !selectedNode.disabled })
                    }
                    title="Skip this step without deleting it"
                  >
                    <Power size={14} /> {selectedNode.disabled ? 'Enable Step' : 'Disable Step'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-success btn-lg inspector-action-btn"
                    onClick={() => onTestNode(selectedNode.id)}
                    disabled={testingNode}
                  >
                    <Play size={14} /> {testingNode ? 'Running...' : 'Test Step'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-lg"
                    onClick={() => onOpenNodeModal(selectedNode.id)}
                    title="Open split parameter & output view"
                  >
                    <Maximize2 size={14} />
                  </button>
                </div>

                <div className="tip-box" style={{ display: 'flex', gap: 9, marginBottom: 0 }}>
                  <Lightbulb size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Beginner Tip:</strong> {blockDefinition.beginnerTip}
                  </div>
                </div>

                {/* Section 1: Step Parameters */}
                <div className="inspector-section-card">
                  <div className="inspector-section-title">Step Parameters</div>

                  <div className="field-group-lg">
                    <label className="field-label">Stage / Block Name</label>
                    <input
                      className="text-input w-full input-lg"
                      value={selectedNode.label}
                      onChange={(e) => onUpdateNode(selectedNode.id, { label: e.target.value })}
                    />
                    <div className="field-help">
                      Displayed in Jenkins Stage View and on your diagram card.
                    </div>
                  </div>

                  {blockDefinition.fields.map((field) => {
                    const val = selectedNode.config?.[field.key];

                    const updateField = (nextValue: unknown) => {
                      onUpdateNode(selectedNode.id, {
                        config: {
                          ...selectedNode.config,
                          [field.key]: nextValue,
                        },
                      });
                    };

                    return (
                      <div key={field.key} className="field-group-lg">
                        {field.type === 'boolean' ? (
                          <label className="checkbox-row">
                            <input
                              type="checkbox"
                              checked={Boolean(val)}
                              onChange={(e) => updateField(e.target.checked)}
                            />
                            <span>{field.label}</span>
                          </label>
                        ) : (
                          <>
                            <label className="field-label">
                              {field.label}
                              {field.required && (
                                <span style={{ color: 'var(--destructive)' }}> *</span>
                              )}
                            </label>
                            {field.type === 'select' ? (
                              <select
                                className="select-input w-full input-lg"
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
                                className="text-input w-full input-lg"
                                min={0}
                                max={10}
                                placeholder={field.placeholder}
                                value={Number(val ?? 0)}
                                onChange={(e) => updateField(Number(e.target.value))}
                              />
                            ) : (
                              <input
                                type="text"
                                className="text-input w-full input-lg"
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
                </div>

                {/* Section 2: Flow, Multi-Env & Error Rules */}
                <div className="inspector-section-card">
                  <div className="inspector-section-title">Flow &amp; Multi-Env Rules</div>

                  <div className="field-group-lg">
                    <label className="field-label">Only Run on Git Branch (Optional)</label>
                    <input
                      className="text-input w-full input-lg"
                      placeholder="e.g. develop, release/*, main"
                      value={selectedNode.whenBranch ?? ''}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { whenBranch: e.target.value })
                      }
                    />
                    <div className="field-help">
                      Generates Jenkins <code>when &#123; branch &apos;...&apos; &#125;</code>.
                    </div>
                  </div>

                  <div className="field-group-lg">
                    <label className="field-label">
                      Only Run for TARGET_ENV Parameter (Optional)
                    </label>
                    <input
                      className="text-input w-full input-lg"
                      placeholder="e.g. dev, qa, staging, prod"
                      value={selectedNode.whenEnv ?? ''}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { whenEnv: e.target.value })
                      }
                    />
                    <div className="field-help">
                      Generates <code>when &#123; expression &#123; params.TARGET_ENV == &apos;...&apos; &#125; &#125;</code>.
                    </div>
                  </div>

                  <div className="field-group-lg">
                    <label className="field-label">Stage Credentials ID (Isolated Binding)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="text-input input-lg"
                        style={{ flex: 1 }}
                        placeholder="DEPLOY_CREDS"
                        value={selectedNode.credentialsVar ?? ''}
                        onChange={(e) =>
                          onUpdateNode(selectedNode.id, { credentialsVar: e.target.value })
                        }
                        title="Environment variable name"
                      />
                      <input
                        className="text-input input-lg"
                        style={{ flex: 1.4 }}
                        placeholder="e.g. prod-server-creds"
                        value={selectedNode.credentialsId ?? ''}
                        onChange={(e) =>
                          onUpdateNode(selectedNode.id, { credentialsId: e.target.value })
                        }
                        title="Jenkins Credentials ID"
                      />
                    </div>
                    <div className="field-help">
                      Isolates credentials per stage via <code>credentials(&apos;...&apos;)</code>.
                    </div>
                  </div>

                  <div className="field-group-lg">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 6,
                      }}
                    >
                      <label className="field-label" style={{ marginBottom: 0 }}>
                        Stage Environment Overrides
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          onUpdateNode(selectedNode.id, {
                            stageEnvironment: [
                              ...(selectedNode.stageEnvironment ?? []),
                              { key: 'TARGET_ENV', value: 'dev' },
                            ],
                          })
                        }
                      >
                        <Plus size={11} /> Add
                      </button>
                    </div>
                    {(selectedNode.stageEnvironment ?? []).map((env, idx) => (
                      <div key={idx} className="env-row" style={{ marginBottom: 6 }}>
                        <input
                          className="text-input input-lg"
                          placeholder="KEY"
                          value={env.key}
                          onChange={(e) => {
                            const next = [...(selectedNode.stageEnvironment ?? [])];
                            next[idx] = { ...env, key: e.target.value };
                            onUpdateNode(selectedNode.id, { stageEnvironment: next });
                          }}
                        />
                        <input
                          className="text-input input-lg"
                          placeholder="value"
                          value={env.value}
                          onChange={(e) => {
                            const next = [...(selectedNode.stageEnvironment ?? [])];
                            next[idx] = { ...env, value: e.target.value };
                            onUpdateNode(selectedNode.id, { stageEnvironment: next });
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() =>
                            onUpdateNode(selectedNode.id, {
                              stageEnvironment: (selectedNode.stageEnvironment ?? []).filter(
                                (_, i) => i !== idx
                              ),
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="field-group-lg" style={{ marginBottom: 0 }}>
                    <label className="field-label">If This Step Fails</label>
                    <select
                      className="select-input w-full input-lg"
                      value={selectedNode.onError ?? 'stop'}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          onError: e.target.value === 'continue' ? 'continue' : 'stop',
                        })
                      }
                    >
                      <option value="stop">Stop Pipeline (Default)</option>
                      <option value="continue">Continue Pipeline Anyway</option>
                    </select>
                  </div>
                </div>

                {/* Section 3: Latest Step Output */}
                {stageResult?.logs && (
                  <div className="inspector-section-card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 8,
                      }}
                    >
                      <span className="inspector-section-title" style={{ marginBottom: 0 }}>
                        Latest Step Output
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenNodeModal(selectedNode.id)}
                      >
                        <Maximize2 size={11} /> Full View
                      </button>
                    </div>
                    <pre className="code-preview" style={{ maxHeight: 170 }}>
                      {stageResult.logs}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'settings' && (
          <div className="inspector-sections">
            <div className="tip-box" style={{ marginBottom: 0 }}>
              Configure where Jenkins runs your pipeline (Agent) and global environment variables.
            </div>

            <div className="inspector-section-card">
              <div className="inspector-section-title">Runner &amp; Options</div>

              <div className="field-group-lg">
                <label className="field-label">Execution Environment (Agent)</label>
                <select
                  className="select-input w-full input-lg"
                  value={settings.agent.type}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      agent: {
                        ...settings.agent,
                        type: e.target.value as PipelineSettings['agent']['type'],
                      },
                    })
                  }
                >
                  <option value="any">Any Available Jenkins Runner (Recommended)</option>
                  <option value="docker">Docker Container Image</option>
                  <option value="label">Specific Jenkins Node Label</option>
                </select>
              </div>

              {settings.agent.type === 'docker' && (
                <div className="field-group-lg">
                  <label className="field-label">Docker Image</label>
                  <input
                    className="text-input w-full input-lg"
                    placeholder="node:22-alpine"
                    value={settings.agent.dockerImage ?? ''}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        agent: { ...settings.agent, dockerImage: e.target.value },
                      })
                    }
                  />
                  <div className="field-help">
                    Example: <code>node:22-alpine</code>, <code>python:3.12-slim</code>
                  </div>
                </div>
              )}

              {settings.agent.type === 'label' && (
                <div className="field-group-lg">
                  <label className="field-label">Jenkins Agent Label</label>
                  <input
                    className="text-input w-full input-lg"
                    placeholder="linux"
                    value={settings.agent.label ?? ''}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        agent: { ...settings.agent, label: e.target.value },
                      })
                    }
                  />
                </div>
              )}

              <div className="field-group-lg">
                <label className="field-label">Timeout (Minutes)</label>
                <input
                  type="number"
                  className="text-input w-full input-lg"
                  min={1}
                  max={1440}
                  value={settings.timeoutMinutes}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      timeoutMinutes: Math.max(1, Number(e.target.value) || 30),
                    })
                  }
                />
              </div>

              <div className="field-group-lg">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.disableConcurrentBuilds}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, disableConcurrentBuilds: e.target.checked })
                    }
                  />
                  <span>Prevent overlapping builds (Recommended)</span>
                </label>
              </div>

              <div className="field-group-lg">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.cleanWorkspaceBeforeBuild}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, cleanWorkspaceBeforeBuild: e.target.checked })
                    }
                  />
                  <span>Clean workspace before build starts</span>
                </label>
              </div>

              <div className="field-group-lg" style={{ marginBottom: 0 }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.parallelFailFast)}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, parallelFailFast: e.target.checked })
                    }
                  />
                  <span>Abort parallel branches on failure (failFast)</span>
                </label>
                <div className="field-help">
                  Adds <code>failFast true</code> to parallel groups so one failing branch aborts sibling branches.
                </div>
              </div>
            </div>

            <div className="inspector-section-card">
              <div className="inspector-section-title">
                Multi-Environment Promotion (TARGET_ENV)
              </div>
              <div className="field-group-lg" style={{ marginBottom: 0 }}>
                <label className="checkbox-row" style={{ marginBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={(settings.deploymentEnvironments ?? []).length > 0}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        deploymentEnvironments: e.target.checked
                          ? ['dev', 'qa', 'staging', 'prod']
                          : undefined,
                      })
                    }
                  />
                  <span>Enable TARGET_ENV choice parameter dropdown</span>
                </label>
                {(settings.deploymentEnvironments ?? []).length > 0 && (
                  <>
                    <input
                      className="text-input w-full input-lg"
                      placeholder="dev, qa, staging, prod"
                      value={(settings.deploymentEnvironments ?? []).join(', ')}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          deploymentEnvironments: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                    <div className="field-help">
                      Generates Jenkins <code>parameters &#123; choice(name: &apos;TARGET_ENV&apos;, ...) &#125;</code> for on-demand environment promotion.
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="inspector-section-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <span className="inspector-section-title" style={{ marginBottom: 0 }}>
                  Environment Variables
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      environment: [...settings.environment, { key: '', value: '' }],
                    })
                  }
                >
                  <Plus size={12} /> Add
                </button>
              </div>

              {settings.environment.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  No environment variables added yet.
                </div>
              ) : (
                settings.environment.map((env, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                    <input
                      className="text-input input-lg"
                      style={{ flex: 1, minWidth: 0 }}
                      placeholder="KEY"
                      value={env.key}
                      onChange={(e) => {
                        const next = [...settings.environment];
                        next[idx] = { ...next[idx], key: e.target.value };
                        onUpdateSettings({ ...settings, environment: next });
                      }}
                    />
                    <input
                      className="text-input input-lg"
                      style={{ flex: 1, minWidth: 0 }}
                      placeholder="value"
                      value={env.value}
                      onChange={(e) => {
                        const next = [...settings.environment];
                        next[idx] = { ...next[idx], value: e.target.value };
                        onUpdateSettings({ ...settings, environment: next });
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const next = settings.environment.filter((_, i) => i !== idx);
                        onUpdateSettings({ ...settings, environment: next });
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'code' && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${codeView === 'jenkinsfile' ? 'btn-primary' : ''}`}
                onClick={() => setCodeView('jenkinsfile')}
              >
                Jenkinsfile
              </button>
              <button
                type="button"
                className={`btn btn-sm ${codeView === 'xml' ? 'btn-primary' : ''}`}
                onClick={() => setCodeView('xml')}
              >
                {compiled?.jobConfigXml.includes('WorkflowMultiBranchProject')
                  ? 'Multibranch XML'
                  : 'WorkflowJob XML'}
              </button>
              <div style={{ flex: 1 }} />
              <button type="button" className="btn btn-sm" onClick={handleCopy}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button type="button" className="btn btn-sm" onClick={handleDownload}>
                <Download size={12} /> Save
              </button>
            </div>

            {compiled && compiled.diagnostics.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                {compiled.diagnostics.map((d, idx) => (
                  <div
                    key={idx}
                    className={`diag-item ${d.severity === 'error' ? 'diag-error' : 'diag-warning'}`}
                    onClick={() => d.nodeId && onSelectNode(d.nodeId)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <AlertTriangle size={13} />
                      {d.message}
                    </div>
                    {d.hint && <div style={{ marginTop: 4, opacity: 0.9 }}>{d.hint}</div>}
                  </div>
                ))}
              </div>
            )}

            <pre className="code-preview">
              {compiled
                ? codeView === 'jenkinsfile'
                  ? compiled.jenkinsfile
                  : compiled.jobConfigXml
                : 'Compiling...'}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
}
