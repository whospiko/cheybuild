import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEdge,
  Background,
  Connection,
  ControlButton,
  Controls,
  Edge,
  MiniMap,
  Node,
  Panel,
  ReactFlow,
  ReactFlowInstance,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import {
  CopyPlus,
  EyeOff,
  FileCode,
  LocateFixed,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minus,
  Play,
  Plus,
  Save,
  Server,
  Trash2,
  Unlock,
  UploadCloud,
  Workflow,
} from 'lucide-react';
import { baasApi } from './api/client';
import { BlockPalette } from './components/BlockPalette';
import { ImportModal } from './components/ImportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { JenkinsModal } from './components/JenkinsModal';
import { PipelineFlowNodeData, PipelineNodeCard } from './components/PipelineNodeCard';
import { RunConsoleDrawer } from './components/RunConsoleDrawer';
import {
  BlockDefinition,
  BlockType,
  CategoryMeta,
  CompiledPipeline,
  JenkinsStatusResponse,
  PipelineGraph,
  PipelineNode,
  PipelineRecord,
  PipelineRunRecord,
  PipelineSettings,
  PipelineTemplate,
  RunTargetMode,
  StageRunState,
} from './types';

const nodeTypes = {
  pipelineBlock: PipelineNodeCard,
};

const DEFAULT_SETTINGS: PipelineSettings = {
  agent: { type: 'any' },
  environment: [],
  timeoutMinutes: 30,
  disableConcurrentBuilds: true,
  cleanWorkspaceBeforeBuild: false,
};

function toFlowEdges(graphEdges: PipelineGraph['edges']): Edge[] {
  return graphEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: true,
    style: { stroke: '#60a5fa', strokeWidth: 2 },
  }));
}

export function App() {
  const [categories, setCategories] = useState<CategoryMeta[]>([]);
  const [blocks, setBlocks] = useState<BlockDefinition[]>([]);
  const [templates, setTemplates] = useState<PipelineTemplate[]>([]);
  const [pipelines, setPipelines] = useState<PipelineRecord[]>([]);
  const [activePipelineId, setActivePipelineId] = useState<string>('');
  const [pipelineName, setPipelineName] = useState<string>('My First Jenkins Pipeline');
  const [settings, setSettings] = useState<PipelineSettings>(DEFAULT_SETTINGS);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<PipelineFlowNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<Node<PipelineFlowNodeData>, Edge> | null>(
    null
  );

  const [compiled, setCompiled] = useState<CompiledPipeline | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string>('');

  const [targetMode, setTargetMode] = useState<RunTargetMode>('sandbox');
  const [jenkinsStatus, setJenkinsStatus] = useState<JenkinsStatusResponse | null>(null);
  const [jenkinsModalOpen, setJenkinsModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const [consoleOpen, setConsoleOpen] = useState(false);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [canvasLocked, setCanvasLocked] = useState(false);
  const [activeRun, setActiveRun] = useState<PipelineRunRecord | null>(null);
  const [runHistory, setRunHistory] = useState<PipelineRunRecord[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);

  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.type, b])), [blocks]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const handleDeleteNode = useCallback(
    (id: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
      setSelectedNodeId((prev) => (prev === id ? null : prev));
      setDirty(true);
    },
    [setEdges, setNodes]
  );

  const applyGraphToCanvas = useCallback(
    (graph: PipelineGraph, currentCatalog: Map<BlockType, BlockDefinition>) => {
      setSettings(graph.settings ?? DEFAULT_SETTINGS);
      setNodes(
        graph.nodes.map((n) => ({
          id: n.id,
          type: 'pipelineBlock',
          position: n.position,
          data: {
            blockType: n.type,
            label: n.label,
            config: n.config ?? {},
            definition: currentCatalog.get(n.type),
            onDeleteNode: handleDeleteNode,
          },
        }))
      );
      setEdges(toFlowEdges(graph.edges));
      setSelectedNodeId(graph.nodes[0]?.id ?? null);
    },
    [handleDeleteNode, setEdges, setNodes]
  );

  const buildCurrentGraph = useCallback((): PipelineGraph => {
    return {
      version: '1.0',
      settings,
      nodes: nodes.map((n) => ({
        id: n.id,
        type: n.data.blockType,
        label: n.data.label,
        position: n.position,
        config: n.data.config ?? {},
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      })),
    };
  }, [edges, nodes, settings]);

  // Initial load from BaaS
  useEffect(() => {
    Promise.all([
      baasApi.getCatalogBlocks(),
      baasApi.getTemplates(),
      baasApi.listPipelines(),
      baasApi.getJenkinsStatus(),
    ])
      .then(([catRes, tplRes, pipeRes, jStatus]) => {
        setCategories(catRes.categories);
        setBlocks(catRes.blocks);
        setTemplates(tplRes.templates);
        setPipelines(pipeRes.pipelines);
        setJenkinsStatus(jStatus);

        const catMap = new Map(catRes.blocks.map((b) => [b.type, b]));
        if (pipeRes.pipelines.length > 0) {
          const first = pipeRes.pipelines[0];
          setActivePipelineId(first.id);
          setPipelineName(first.name);
          applyGraphToCanvas(first.graph, catMap);
          baasApi.listPipelineRuns(first.id).then((r) => setRunHistory(r.runs)).catch(() => undefined);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to connect to BaaS'));
  }, [applyGraphToCanvas]);

  // Debounced live compilation against BaaS (only updates nodes if diagnostics changed)
  useEffect(() => {
    if (nodes.length === 0 && !activePipelineId) return;
    const timer = setTimeout(() => {
      const graph = buildCurrentGraph();
      baasApi
        .compileGraph(graph)
        .then((res) => {
          setCompiled(res);
          const errorNodeIds = new Set(
            res.diagnostics.filter((d) => d.severity === 'error' && d.nodeId).map((d) => d.nodeId!)
          );
          setNodes((prev) => {
            let changed = false;
            const next = prev.map((n) => {
              const nextErr = errorNodeIds.has(n.id);
              const nextDef = blockMap.get(n.data.blockType) ?? n.data.definition;
              if (n.data.hasError === nextErr && n.data.definition === nextDef) {
                return n;
              }
              changed = true;
              return {
                ...n,
                data: {
                  ...n.data,
                  hasError: nextErr,
                  definition: nextDef,
                },
              };
            });
            return changed ? next : prev;
          });
        })
        .catch(() => undefined);
    }, 220);
    return () => clearTimeout(timer);
  }, [nodes.length, edges, settings, activePipelineId, blockMap, buildCurrentGraph, setNodes]);

  // Sync live stage statuses onto canvas nodes
  useEffect(() => {
    if (!activeRun) return;
    const statusByName = new Map<string, StageRunState['status']>(
      activeRun.stages.map((s) => [s.name, s.status])
    );
    setNodes((prev) => {
      let changed = false;
      const next = prev.map((n) => {
        const nextStatus = statusByName.get(n.data.label.trim());
        if (n.data.stageStatus === nextStatus) return n;
        changed = true;
        return {
          ...n,
          data: {
            ...n.data,
            stageStatus: nextStatus,
          },
        };
      });
      return changed ? next : prev;
    });
  }, [activeRun, setNodes]);

  const handleBackToPipeline = useCallback(() => {
    if (!rfInstance) return;
    if (nodes.length === 0) {
      void rfInstance.setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 350 });
      return;
    }
    void rfInstance.fitView({ padding: 0.25, duration: 400 });
  }, [nodes.length, rfInstance]);

  const selectPipeline = async (pipe: PipelineRecord) => {
    setActivePipelineId(pipe.id);
    setPipelineName(pipe.name);
    applyGraphToCanvas(pipe.graph, blockMap);
    setDirty(false);
    const runsRes = await baasApi.listPipelineRuns(pipe.id).catch(() => ({ runs: [] }));
    setRunHistory(runsRes.runs);
    setActiveRun(runsRes.runs[0] ?? null);
  };

  const handleSavePipeline = async (): Promise<PipelineRecord | null> => {
    setSaving(true);
    try {
      const graph = buildCurrentGraph();
      if (activePipelineId) {
        const res = await baasApi.updatePipeline(activePipelineId, {
          name: pipelineName,
          graph,
        });
        setPipelines((prev) => prev.map((p) => (p.id === res.pipeline.id ? res.pipeline : p)));
        setCompiled(res.compiled);
        setDirty(false);
        showToast('Saved pipeline');
        return res.pipeline;
      } else {
        const res = await baasApi.createPipeline({
          name: pipelineName || 'Untitled Pipeline',
          graph,
        });
        setPipelines((prev) => [res.pipeline, ...prev]);
        setActivePipelineId(res.pipeline.id);
        setCompiled(res.compiled);
        setDirty(false);
        showToast('Created pipeline');
        return res.pipeline;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNew = async () => {
    try {
      const starter = templates[0];
      const graph: PipelineGraph = starter
        ? starter.graph
        : { version: '1.0', settings: DEFAULT_SETTINGS, nodes: [], edges: [] };
      const res = await baasApi.createPipeline({
        name: `New Pipeline ${pipelines.length + 1}`,
        description: 'Created in Drag & Drop Studio',
        graph,
      });
      setPipelines((prev) => [res.pipeline, ...prev]);
      await selectPipeline(res.pipeline);
      showToast('Created new pipeline');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create pipeline');
    }
  };

  const handleDuplicate = async () => {
    if (!activePipelineId) return;
    try {
      if (dirty) {
        await handleSavePipeline();
      }
      const res = await baasApi.duplicatePipeline(activePipelineId);
      setPipelines((prev) => [res.pipeline, ...prev]);
      await selectPipeline(res.pipeline);
      showToast('Duplicated pipeline');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to duplicate pipeline');
    }
  };

  const handleDeleteCurrent = async () => {
    if (!activePipelineId || pipelines.length <= 1) return;
    try {
      await baasApi.deletePipeline(activePipelineId);
      const remaining = pipelines.filter((p) => p.id !== activePipelineId);
      setPipelines(remaining);
      if (remaining[0]) {
        await selectPipeline(remaining[0]);
      }
      showToast('Pipeline deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete pipeline');
    }
  };

  const addBlockAtPosition = (type: BlockType, position: { x: number; y: number }) => {
    const def = blockMap.get(type);
    if (!def) return;
    const id = `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newNode: Node<PipelineFlowNodeData> = {
      id,
      type: 'pipelineBlock',
      position,
      data: {
        blockType: type,
        label: def.title,
        config: { ...def.defaultConfig },
        definition: def,
        onDeleteNode: handleDeleteNode,
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setDirty(true);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const type = event.dataTransfer.getData('application/jdd-block') as BlockType;
    if (!type || !rfInstance) return;
    const pos = rfInstance.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    addBlockAtPosition(type, pos);
  };

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            animated: true,
            style: { stroke: '#60a5fa', strokeWidth: 2 },
          },
          eds
        )
      );
      setDirty(true);
    },
    [setEdges]
  );

  const handleUpdateNode = (
    nodeId: string,
    patch: { label?: string; config?: Record<string, unknown> }
  ) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                label: patch.label ?? n.data.label,
                config: patch.config ?? n.data.config,
              },
            }
          : n
      )
    );
    setDirty(true);
  };

  const subscribeToRunStream = (runId: string) => {
    eventSourceRef.current?.close();
    const es = new EventSource(`/api/runs/${runId}/stream`);
    eventSourceRef.current = es;

    es.addEventListener('snapshot', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as { run: PipelineRunRecord };
      setActiveRun(payload.run);
    });

    es.addEventListener('log', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as { chunk: string };
      setActiveRun((prev) => (prev ? { ...prev, logs: prev.logs + payload.chunk } : prev));
    });

    es.addEventListener('stages', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as { stages: StageRunState[] };
      setActiveRun((prev) => (prev ? { ...prev, stages: payload.stages } : prev));
    });

    es.addEventListener('complete', (e) => {
      const payload = JSON.parse((e as MessageEvent).data) as { run: PipelineRunRecord };
      setActiveRun(payload.run);
      setRunHistory((prev) => [payload.run, ...prev.filter((r) => r.id !== payload.run.id)]);
      es.close();
    });
  };

  const handleRunPipeline = async () => {
    const saved = dirty || !activePipelineId ? await handleSavePipeline() : pipelines.find((p) => p.id === activePipelineId) ?? null;
    if (!saved) return;
    try {
      const res = await baasApi.startRun(saved.id, targetMode, false);
      setActiveRun(res.run);
      setRunHistory((prev) => [res.run, ...prev]);
      setConsoleOpen(true);
      subscribeToRunStream(res.run.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not start pipeline');
    }
  };

  const handleSyncJenkins = async () => {
    const saved = dirty || !activePipelineId ? await handleSavePipeline() : pipelines.find((p) => p.id === activePipelineId) ?? null;
    if (!saved) return;
    try {
      const res = await baasApi.syncToJenkins(saved.id);
      showToast(`Synced "${res.jobName}" (${res.action}) to Jenkins Core!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  const selectedFlowNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedPipelineNode: PipelineNode | null = selectedFlowNode
    ? {
        id: selectedFlowNode.id,
        type: selectedFlowNode.data.blockType,
        label: selectedFlowNode.data.label,
        position: selectedFlowNode.position,
        config: selectedFlowNode.data.config,
      }
    : null;

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">
            <Workflow size={18} />
          </div>
          <div>
            <div className="brand-title">Jenkins Drag &amp; Drop Studio</div>
            <div className="brand-sub">Visual CI/CD BaaS · Powered by Jenkins Core</div>
          </div>
        </div>

        <div className="topbar-center">
          <select
            className="select-input"
            value={activePipelineId}
            onChange={(e) => {
              const found = pipelines.find((p) => p.id === e.target.value);
              if (found) void selectPipeline(found);
            }}
          >
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            className="text-input"
            style={{ width: 190 }}
            value={pipelineName}
            onChange={(e) => {
              setPipelineName(e.target.value);
              setDirty(true);
            }}
            placeholder="Pipeline Name"
          />

          <button type="button" className="btn btn-sm" onClick={handleCreateNew} title="New Pipeline">
            <Plus size={13} /> New
          </button>
          <button type="button" className="btn btn-sm" onClick={handleDuplicate} title="Duplicate">
            <CopyPlus size={13} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDeleteCurrent}
            disabled={pipelines.length <= 1}
            title="Delete Pipeline"
          >
            <Trash2 size={13} />
          </button>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn btn-sm" onClick={() => setImportModalOpen(true)}>
            <FileCode size={13} /> Import Jenkinsfile
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setJenkinsModalOpen(true)}
            title="Configure Jenkins Core Server"
          >
            <Server
              size={13}
              style={{ color: jenkinsStatus?.connected ? '#10b981' : '#f59e0b' }}
            />
            {jenkinsStatus?.connected
              ? `Jenkins v${jenkinsStatus.jenkinsVersion ?? ''}`
              : 'Jenkins Core'}
          </button>

          {jenkinsStatus?.connected && (
            <button type="button" className="btn btn-sm" onClick={handleSyncJenkins}>
              <UploadCloud size={13} /> Sync Job
            </button>
          )}

          <select
            className="select-input"
            value={targetMode}
            onChange={(e) => setTargetMode(e.target.value as RunTargetMode)}
            title="Choose where to run"
          >
            <option value="sandbox">Run in Local Sandbox</option>
            <option value="jenkins">Run on Jenkins Core</option>
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleSavePipeline()}
            disabled={saving}
          >
            <Save size={13} /> {dirty ? 'Save*' : 'Saved'}
          </button>

          <button
            type="button"
            className="btn btn-success"
            onClick={() => void handleRunPipeline()}
            disabled={compiled ? !compiled.valid : false}
          >
            <Play size={13} /> Run Pipeline
          </button>
        </div>
      </header>

      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 64,
            right: 18,
            zIndex: 60,
            background: '#1e293b',
            border: '1px solid #3b82f6',
            color: '#f8fafc',
            padding: '8px 14px',
            borderRadius: 8,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          }}
        >
          {toast}
        </div>
      )}

      <div className="workspace-body">
        <BlockPalette
          categories={categories}
          blocks={blocks}
          templates={templates}
          onQuickAddBlock={(type) => {
            const x = 160 + nodes.length * 40;
            const y = 140 + (nodes.length % 3) * 60;
            addBlockAtPosition(type, { x, y });
          }}
          onLoadTemplate={(tpl) => {
            setPipelineName(tpl.name);
            applyGraphToCanvas(tpl.graph, blockMap);
            setDirty(true);
            showToast(`Loaded "${tpl.name}" template`);
          }}
        />

        <div className="canvas-column">
          <div
            className="canvas-wrapper"
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={onDrop}
          >
            <div className="canvas-empty-hint">
              Drag blocks from the left, connect right dot → left dot to order stages (or branch for
              parallel!)
            </div>
            <ReactFlow
              colorMode="dark"
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              minZoom={0.15}
              maxZoom={2.5}
              nodesDraggable={!canvasLocked}
              nodesConnectable={!canvasLocked}
              elementsSelectable={!canvasLocked}
              onNodesChange={(changes) => {
                onNodesChange(changes);
                if (changes.some((c) => c.type === 'position' || c.type === 'remove')) {
                  setDirty(true);
                }
              }}
              onEdgesChange={(changes) => {
                onEdgesChange(changes);
                if (changes.some((c) => c.type === 'remove')) setDirty(true);
              }}
              onConnect={onConnect}
              onNodeClick={(_e, node) => setSelectedNodeId(node.id)}
              onInit={setRfInstance}
              fitView
              fitViewOptions={{ padding: 0.25 }}
            >
              <Background color="#1e293b" gap={18} />
              <Controls showZoom={false} showFitView={false} showInteractive={false}>
                <ControlButton
                  onClick={() => void rfInstance?.zoomIn({ duration: 200 })}
                  title="Zoom In"
                  aria-label="Zoom In"
                >
                  <Plus size={14} />
                </ControlButton>
                <ControlButton
                  onClick={() => void rfInstance?.zoomOut({ duration: 200 })}
                  title="Zoom Out"
                  aria-label="Zoom Out"
                >
                  <Minus size={14} />
                </ControlButton>
                <ControlButton
                  onClick={handleBackToPipeline}
                  title="Center / Back to Pipeline"
                  aria-label="Center / Back to Pipeline"
                >
                  <Maximize2 size={13} />
                </ControlButton>
                <ControlButton
                  onClick={() => {
                    const next = !canvasLocked;
                    setCanvasLocked(next);
                    showToast(next ? 'Blocks locked (pan & zoom only)' : 'Canvas unlocked');
                  }}
                  title={canvasLocked ? 'Unlock Blocks' : 'Lock Blocks'}
                  aria-label={canvasLocked ? 'Unlock Blocks' : 'Lock Blocks'}
                >
                  {canvasLocked ? <Lock size={13} /> : <Unlock size={13} />}
                </ControlButton>
              </Controls>
              <Panel position="top-right" style={{ margin: '12px 12px 0 0' }}>
                <button
                  type="button"
                  className="btn btn-sm minimap-toggle-btn"
                  onClick={handleBackToPipeline}
                  title="Move camera back to your pipeline blocks"
                >
                  <LocateFixed size={12} /> Back to Pipeline
                </button>
              </Panel>
              {showMiniMap && (
                <MiniMap
                  pannable
                  zoomable
                  maskColor="rgba(15, 23, 42, 0.72)"
                  nodeColor="#3b82f6"
                  style={{
                    width: 136,
                    height: 84,
                    background: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: 8,
                    margin: '0 12px 30px 0',
                  }}
                />
              )}
              <Panel
                position="bottom-right"
                style={{
                  margin: showMiniMap ? '0 14px 118px 0' : '0 12px 30px 0',
                }}
              >
                <button
                  type="button"
                  className="btn btn-sm minimap-toggle-btn"
                  onClick={() => setShowMiniMap((v) => !v)}
                  title={showMiniMap ? 'Hide MiniMap' : 'Show MiniMap'}
                >
                  {showMiniMap ? <EyeOff size={11} /> : <MapIcon size={11} />}
                  {showMiniMap ? 'Hide Map' : 'Show Map'}
                </button>
              </Panel>
            </ReactFlow>
          </div>

          <RunConsoleDrawer
            open={consoleOpen}
            onToggleOpen={() => setConsoleOpen((v) => !v)}
            activeRun={activeRun}
            history={runHistory}
            onSelectRun={(r) => {
              setActiveRun(r);
              setConsoleOpen(true);
            }}
            onStopRun={(id) => void baasApi.stopRun(id)}
          />
        </div>

        <InspectorPanel
          selectedNode={selectedPipelineNode}
          blockDefinition={selectedPipelineNode ? blockMap.get(selectedPipelineNode.type) ?? null : null}
          settings={settings}
          compiled={compiled}
          onUpdateNode={handleUpdateNode}
          onUpdateSettings={(next) => {
            setSettings(next);
            setDirty(true);
          }}
          onSelectNode={(id) => setSelectedNodeId(id)}
        />
      </div>

      <JenkinsModal
        open={jenkinsModalOpen}
        onClose={() => setJenkinsModalOpen(false)}
        onStatusChange={(s) => setJenkinsStatus(s)}
      />

      <ImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImportGraph={(graph) => {
          applyGraphToCanvas(graph, blockMap);
          setDirty(true);
          showToast('Converted Jenkinsfile into visual blocks!');
        }}
      />
    </div>
  );
}

export default App;
