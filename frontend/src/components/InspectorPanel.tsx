import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Lightbulb,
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
      Pick<PipelineNode, 'label' | 'config' | 'disabled' | 'onError' | 'whenBranch' | 'notes'>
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
      <div className="tab-bar" style={{ alignItems: 'center' }}>
        <button
          type="button"
          className={`tab-btn ${tab === 'block' ? 'active' : ''}`}
          onClick={() => setTab('block')}
        >
          <Sliders size={13} /> Block
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => setTab('settings')}
        >
          <Settings size={13} /> Pipeline
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'code' ? 'active' : ''}`}
          onClick={() => setTab('code')}
        >
          <Code2 size={13} /> Jenkinsfile
          {errorCount > 0 && <span className="badge badge-red">{errorCount}</span>}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={onClose}
          title="Close Panel"
          style={{ padding: '5px 7px' }}
        >
          <X size={14} />
        </button>
      </div>

      <div className="panel-scroll">
        {tab === 'block' && (
          <>
            {!selectedNode || !blockDefinition ? (
              <div className="tip-box">
                Click any block on the canvas to configure its options using simple beginner forms —
                no coding needed!
              </div>
            ) : (
              <div>
                <div className="tip-box" style={{ display: 'flex', gap: 8 }}>
                  <Lightbulb size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <strong>{blockDefinition.title}:</strong> {blockDefinition.beginnerTip}
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">Stage / Block Name</label>
                  <input
                    className="text-input w-full"
                    value={selectedNode.label}
                    onChange={(e) => onUpdateNode(selectedNode.id, { label: e.target.value })}
                  />
                  <div className="field-help">
                    Shown in Jenkins Stage View and your pipeline diagram.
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
                              placeholder={field.placeholder}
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

                <hr
                  style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '14px 0' }}
                />

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <span className="category-title" style={{ marginBottom: 0 }}>
                    n8n-Style Flow Controls
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        onUpdateNode(selectedNode.id, { disabled: !selectedNode.disabled })
                      }
                      title="Skip this step without deleting it"
                    >
                      <Power size={11} /> {selectedNode.disabled ? 'Enable' : 'Disable'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-success"
                      onClick={() => onTestNode(selectedNode.id)}
                      disabled={testingNode}
                    >
                      <Play size={11} /> {testingNode ? 'Testing...' : 'Test Step'}
                    </button>
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">Only Run on Branch (Optional)</label>
                  <input
                    className="text-input w-full"
                    placeholder="e.g. main"
                    value={selectedNode.whenBranch ?? ''}
                    onChange={(e) => onUpdateNode(selectedNode.id, { whenBranch: e.target.value })}
                  />
                  <div className="field-help">
                    Compiles to Jenkins <code>when &#123; branch &apos;...&apos; &#125;</code>.
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">On Error Behavior</label>
                  <select
                    className="select-input w-full"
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

                {stageResult?.logs && (
                  <div className="field-group">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 4,
                      }}
                    >
                      <label className="field-label" style={{ marginBottom: 0 }}>
                        Latest Step Output
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => onOpenNodeModal(selectedNode.id)}
                      >
                        Expand
                      </button>
                    </div>
                    <pre className="code-preview" style={{ maxHeight: 140 }}>
                      {stageResult.logs}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'settings' && (
          <div>
            <div className="tip-box">
              Configure where Jenkins runs your pipeline (Agent) and global environment variables.
            </div>

            <div className="field-group">
              <label className="field-label">Execution Environment (Agent)</label>
              <select
                className="select-input w-full"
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
              <div className="field-group">
                <label className="field-label">Docker Image</label>
                <input
                  className="text-input w-full"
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
                  Example: <code>node:22-alpine</code>, <code>python:3.12-slim</code>,{' '}
                  <code>maven:3.9-eclipse-temurin-21</code>
                </div>
              </div>
            )}

            {settings.agent.type === 'label' && (
              <div className="field-group">
                <label className="field-label">Jenkins Agent Label</label>
                <input
                  className="text-input w-full"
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

            <div className="field-group">
              <label className="field-label">Timeout (Minutes)</label>
              <input
                type="number"
                className="text-input w-full"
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

            <div className="field-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.disableConcurrentBuilds}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, disableConcurrentBuilds: e.target.checked })
                  }
                />
                Prevent overlapping builds (Recommended)
              </label>
            </div>

            <div className="field-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.cleanWorkspaceBeforeBuild}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, cleanWorkspaceBeforeBuild: e.target.checked })
                  }
                />
                Clean workspace before build starts
              </label>
            </div>

            <div className="field-group" style={{ marginTop: 18 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <span className="field-label" style={{ marginBottom: 0 }}>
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
                  <Plus size={12} /> Add Variable
                </button>
              </div>

              {settings.environment.map((env, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  <input
                    className="text-input"
                    style={{ flex: 1 }}
                    placeholder="KEY"
                    value={env.key}
                    onChange={(e) => {
                      const next = [...settings.environment];
                      next[idx] = { ...next[idx], key: e.target.value };
                      onUpdateSettings({ ...settings, environment: next });
                    }}
                  />
                  <input
                    className="text-input"
                    style={{ flex: 1 }}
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
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'code' && (
          <div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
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
                WorkflowJob XML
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
              <div style={{ marginBottom: 10 }}>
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
                    {d.hint && <div style={{ marginTop: 3, opacity: 0.9 }}>{d.hint}</div>}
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
