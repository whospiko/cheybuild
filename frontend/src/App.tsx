import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEdge,
  Background,
  Connection,
  ConnectionMode,
  ControlButton,
  Controls,
  Edge,
  MiniMap,
  Node,
  Panel,
  ReactFlow,
  ReactFlowInstance,
  reconnectEdge,
  useEdgesState,
  useNodesState,
  useUpdateNodeInternals,
} from '@xyflow/react';
import {
  Check,
  ChevronDown,
  Code2,
  CopyPlus,
  EyeOff,
  FileCode,
  LocateFixed,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minus,
  Moon,
  Play,
  Plus,
  Redo2,
  Save,
  Server,
  Settings,
  Sun,
  Trash2,
  Undo2,
  Unlock,
  UploadCloud,
  Wand2,
} from 'lucide-react';
import { baasApi } from './api/client';
import { BlockPalette } from './components/BlockPalette';
import { ImportModal } from './components/ImportModal';
import { InspectorPanel, InspectorTab } from './components/InspectorPanel';
import { JenkinsModal } from './components/JenkinsModal';
import { NodeDetailModal } from './components/NodeDetailModal';
import { PipelineEdgeData, PipelineEdgeLine } from './components/PipelineEdgeLine';
import { PipelineFlowNodeData, PipelineNodeCard } from './components/PipelineNodeCard';
import { QuickAddMenu } from './components/QuickAddMenu';
import { RunConsoleDrawer } from './components/RunConsoleDrawer';
import { computeTidyLayout } from './utils/autoLayout';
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

const edgeTypes = {
  pipelineEdge: PipelineEdgeLine,
};

const DEFAULT_SETTINGS: PipelineSettings = {
  agent: { type: 'any' },
  environment: [],
  timeoutMinutes: 30,
  disableConcurrentBuilds: true,
  cleanWorkspaceBeforeBuild: false,
  parallelFailFast: false,
};

function isSubAttachmentEdge(edge: {
  sourceHandle?: string | null;
  targetHandle?: string | null;
}): boolean {
  return Boolean(
    edge.sourceHandle?.startsWith('sub-') || edge.targetHandle === 'sub-in'
  );
}

function toFlowEdges(
  graphEdges: PipelineGraph['edges'],
  handlers?: {
    onInsertBetween?: PipelineEdgeData['onInsertBetween'];
    onDeleteEdge?: PipelineEdgeData['onDeleteEdge'];
  }
): Edge[] {
  return graphEdges.map((e) => {
    const isSub = isSubAttachmentEdge(e);
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? undefined,
      targetHandle: e.targetHandle ?? undefined,
      type: 'pipelineEdge',
      animated: !isSub,
      style: isSub
        ? {
            stroke: 'color-mix(in oklch, var(--muted-foreground) 72%, transparent)',
            strokeWidth: 2,
            strokeDasharray: '6 5',
          }
        : { stroke: 'var(--primary)', strokeWidth: 2.5 },
      data: {
        ...(handlers ?? {}),
        isSubEdge: isSub,
      },
    };
  });
}

/** Forces handleBounds measurement after graph loads or StrictMode remounts so edges always render. */
function FlowInternalsSync({
  revision,
  nodeIdsKey,
}: {
  revision: number;
  nodeIdsKey: string;
}) {
  const updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => {
    if (!nodeIdsKey) return;
    const ids = nodeIdsKey.split(',');
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      updateNodeInternals(ids);
      raf2 = requestAnimationFrame(() => {
        updateNodeInternals(ids);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [revision, nodeIdsKey, updateNodeInternals]);
  return null;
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
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [graphRevision, setGraphRevision] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<Node<PipelineFlowNodeData>, Edge> | null>(
    null
  );

  const [compiled, setCompiled] = useState<CompiledPipeline | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string>('');

  const [targetMode, setTargetMode] = useState<RunTargetMode>('sandbox');
  const [sandboxBranch, setSandboxBranch] = useState<string>('main');
  const [sandboxTargetEnv, setSandboxTargetEnv] = useState<string>('');
  const [jenkinsStatus, setJenkinsStatus] = useState<JenkinsStatusResponse | null>(null);
  const [jenkinsModalOpen, setJenkinsModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const [consoleOpen, setConsoleOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pipelineMenuOpen, setPipelineMenuOpen] = useState(false);
  const pipelineMenuRef = useRef<HTMLDivElement | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('block');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('jdd-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [canvasLocked, setCanvasLocked] = useState(false);
  const [nodeModalId, setNodeModalId] = useState<string | null>(null);
  const [testingNodeId, setTestingNodeId] = useState<string | null>(null);
  const [quickAddState, setQuickAddState] = useState<
    | {
        mode: 'after';
        sourceNodeId: string;
        screenX: number;
        screenY: number;
        flowPosition: { x: number; y: number };
      }
    | {
        mode: 'between';
        edgeId: string;
        sourceNodeId: string;
        targetNodeId: string;
        screenX: number;
        screenY: number;
      }
    | null
  >(null);
  const connectingStartRef = useRef<{ nodeId: string; handleType: 'source' | 'target' } | null>(
    null
  );
  const reconnectingEdgeRef = useRef<{ edge: Edge; handleType: 'source' | 'target' } | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ nodes: Node<PipelineFlowNodeData>[]; edges: Edge[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ nodes: Node<PipelineFlowNodeData>[]; edges: Edge[] }>>([]);
  const [activeRun, setActiveRun] = useState<PipelineRunRecord | null>(null);
  const [runHistory, setRunHistory] = useState<PipelineRunRecord[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const blockMap = useMemo(() => new Map(blocks.map((b) => [b.type, b])), [blocks]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('jdd-theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const pushUndo = useCallback(() => {
    setUndoStack((prev) => [
      ...prev.slice(-24),
      { nodes: nodesRef.current, edges: edgesRef.current },
    ]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { nodes: nodesRef.current, edges: edgesRef.current }]);
      setNodes(last.nodes);
      setEdges(last.edges);
      setDirty(true);
      return prev.slice(0, -1);
    });
  }, [setEdges, setNodes]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, { nodes: nodesRef.current, edges: edgesRef.current }]);
      setNodes(next.nodes);
      setEdges(next.edges);
      setDirty(true);
      return prev.slice(0, -1);
    });
  }, [setEdges, setNodes]);

  const handleDeleteNode = useCallback(
    (id: string) => {
      pushUndo();
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
      setSelectedNodeId((prev) => (prev === id ? null : prev));
      setNodeModalId((prev) => (prev === id ? null : prev));
      setDirty(true);
    },
    [pushUndo, setEdges, setNodes]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      pushUndo();
      setEdges((eds) => eds.filter((e) => e.id !== edgeId));
      setDirty(true);
    },
    [pushUndo, setEdges]
  );

  const handleInsertBetweenPrompt = useCallback(
    (edgeId: string, source: string, target: string, clientX: number, clientY: number) => {
      setQuickAddState({
        mode: 'between',
        edgeId,
        sourceNodeId: source,
        targetNodeId: target,
        screenX: clientX,
        screenY: clientY,
      });
    },
    []
  );

  const handleQuickAddAfterPrompt = useCallback(
    (sourceNodeId: string, clientX: number, clientY: number) => {
      const src = nodesRef.current.find((n) => n.id === sourceNodeId);
      const flowPosition = src
        ? { x: src.position.x + 290, y: src.position.y }
        : { x: 300, y: 180 };
      setQuickAddState({
        mode: 'after',
        sourceNodeId,
        screenX: clientX,
        screenY: clientY,
        flowPosition,
      });
    },
    []
  );

  const handleDuplicateNode = useCallback(
    (id: string) => {
      const src = nodesRef.current.find((n) => n.id === id);
      if (!src) return;
      pushUndo();
      const newId = `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const copy: Node<PipelineFlowNodeData> = {
        ...src,
        id: newId,
        position: { x: src.position.x + 40, y: src.position.y + 70 },
        selected: false,
        data: {
          ...src.data,
          label: `${src.data.label} (Copy)`,
          config: { ...src.data.config },
          stageStatus: undefined,
          stageDurationMs: undefined,
        },
      };
      setNodes((nds) => [...nds, copy]);
      setSelectedNodeId(newId);
      setDirty(true);
    },
    [pushUndo, setNodes]
  );

  const handleToggleDisableNode = useCallback(
    (id: string) => {
      pushUndo();
      setNodes((nds) =>
        nds.map((n) =>
          n.id === id
            ? {
                ...n,
                data: {
                  ...n.data,
                  disabled: !n.data.disabled,
                },
              }
            : n
        )
      );
      setDirty(true);
    },
    [pushUndo, setNodes]
  );

  const testNodeRef = useRef<(id: string) => void>(() => {});

  const makeNodeCallbacks = useCallback(
    () => ({
      onDeleteNode: handleDeleteNode,
      onDuplicateNode: handleDuplicateNode,
      onToggleDisableNode: handleToggleDisableNode,
      onQuickAddAfter: handleQuickAddAfterPrompt,
      onQuickAddSubNode: (hubId: string, subType: 'sub_env' | 'sub_creds' | 'sub_task', sourceHandle: string) => {
        quickAddSubNodeRef.current(hubId, subType, sourceHandle);
      },
      onTestNode: (id: string) => testNodeRef.current(id),
    }),
    [handleDeleteNode, handleDuplicateNode, handleQuickAddAfterPrompt, handleToggleDisableNode]
  );

  const quickAddSubNodeRef = useRef<
    (hubId: string, subType: 'sub_env' | 'sub_creds' | 'sub_task', sourceHandle: string) => void
  >(() => {});

  const applyGraphToCanvas = useCallback(
    (graph: PipelineGraph, currentCatalog: Map<BlockType, BlockDefinition>) => {
      const cbs = makeNodeCallbacks();
      setSettings(graph.settings ?? DEFAULT_SETTINGS);
      setSandboxTargetEnv(graph.settings?.deploymentEnvironments?.[0] ?? '');
      const rawNodes: Node<PipelineFlowNodeData>[] = graph.nodes.map((n) => ({
        id: n.id,
        type: 'pipelineBlock',
        position: n.position,
        data: {
          blockType: n.type,
          label: n.label,
          config: n.config ?? {},
          disabled: n.disabled,
          onError: n.onError,
          whenBranch: n.whenBranch,
          whenEnv: n.whenEnv,
          stageEnvironment: n.stageEnvironment,
          credentialsId: n.credentialsId,
          credentialsVar: n.credentialsVar,
          notes: n.notes,
          definition: currentCatalog.get(n.type),
          ...cbs,
        },
      }));
      const flowEdges = toFlowEdges(graph.edges, {
        onInsertBetween: handleInsertBetweenPrompt,
        onDeleteEdge: handleDeleteEdge,
      });

      // Automatically spread cramped layouts (e.g., from older 230px card spacing) so wires stay clearly visible
      const nodeMap = new Map(rawNodes.map((n) => [n.id, n]));
      const hasCrampedWire = flowEdges.some((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return false;
        const dx = t.position.x - s.position.x;
        const dy = Math.abs(t.position.y - s.position.y);
        return dy < 90 && dx > 0 && dx < 210;
      });

      setNodes(hasCrampedWire ? computeTidyLayout(rawNodes, flowEdges) : rawNodes);
      setEdges(flowEdges);
      setGraphRevision((r) => r + 1);
      setSelectedNodeId(null);
      setInspectorOpen(false);
      setUndoStack([]);
      setRedoStack([]);
    },
    [handleDeleteEdge, handleInsertBetweenPrompt, makeNodeCallbacks, setEdges, setNodes]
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
        disabled: n.data.disabled,
        onError: n.data.onError,
        whenBranch: n.data.whenBranch,
        whenEnv: n.data.whenEnv,
        stageEnvironment: n.data.stageEnvironment,
        credentialsId: n.data.credentialsId,
        credentialsVar: n.data.credentialsVar,
        notes: n.data.notes,
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
      })),
    };
  }, [edges, nodes, settings]);

  // Initial load from BaaS (cancellation guard prevents React StrictMode double-load race)
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      baasApi.getCatalogBlocks(),
      baasApi.getTemplates(),
      baasApi.listPipelines(),
      baasApi.getJenkinsStatus(),
    ])
      .then(([catRes, tplRes, pipeRes, jStatus]) => {
        if (cancelled) return;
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
          baasApi
            .listPipelineRuns(first.id)
            .then((r) => {
              if (!cancelled) setRunHistory(r.runs);
            })
            .catch(() => undefined);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to connect to BaaS');
        }
      })
      .finally(() => {
        if (!cancelled) setInitialLoaded(true);
      });
    return () => {
      cancelled = true;
    };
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

  // Sync live stage statuses & durations onto canvas nodes
  useEffect(() => {
    if (!activeRun) return;
    const byNodeId = new Map<string, StageRunState>();
    const byName = new Map<string, StageRunState>();
    for (const s of activeRun.stages) {
      if (s.nodeId) byNodeId.set(s.nodeId, s);
      byName.set(s.name, s);
    }
    setNodes((prev) => {
      let changed = false;
      const next = prev.map((n) => {
        const match = byNodeId.get(n.id) ?? byName.get(n.data.label.trim());
        const nextStatus = match?.status;
        const nextDur = match?.durationMs;
        if (n.data.stageStatus === nextStatus && n.data.stageDurationMs === nextDur) return n;
        changed = true;
        return {
          ...n,
          data: {
            ...n.data,
            stageStatus: nextStatus,
            stageDurationMs: nextDur,
          },
        };
      });
      return changed ? next : prev;
    });
  }, [activeRun, setNodes]);

  // Debounced auto-save so wires, positions, and edits persist across browser refresh
  useEffect(() => {
    if (!dirty || !activePipelineId || saving) return;
    const timer = setTimeout(() => {
      const graph = buildCurrentGraph();
      baasApi
        .updatePipeline(activePipelineId, {
          name: pipelineName,
          graph,
        })
        .then((res) => {
          setPipelines((prev) => prev.map((p) => (p.id === res.pipeline.id ? res.pipeline : p)));
          setCompiled(res.compiled);
          setDirty(false);
        })
        .catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [dirty, activePipelineId, saving, pipelineName, buildCurrentGraph]);

  useEffect(() => {
    if (!pipelineMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (pipelineMenuRef.current && !pipelineMenuRef.current.contains(e.target as globalThis.Node)) {
        setPipelineMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [pipelineMenuOpen]);

  // Undo / Redo keyboard shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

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

  const addBlockAtPosition = (type: BlockType, position: { x: number; y: number }): string | null => {
    const def = blockMap.get(type);
    if (!def) return null;
    pushUndo();
    const id = `blk-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const cbs = makeNodeCallbacks();
    const newNode: Node<PipelineFlowNodeData> = {
      id,
      type: 'pipelineBlock',
      position,
      data: {
        blockType: type,
        label: def.title,
        config: { ...def.defaultConfig },
        definition: def,
        ...cbs,
      },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setDirty(true);
    return id;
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

  const connectNodesCleanly = useCallback(
    (
      source: string,
      target: string,
      sourceHandle: string | null = null,
      targetHandle: string | null = null
    ) => {
      if (!source || !target || source === target) return;
      const srcNode = nodesRef.current.find((n) => n.id === source);
      const tgtNode = nodesRef.current.find((n) => n.id === target);
      if (srcNode?.data.blockType === 'post_action') return;
      if (tgtNode?.data.blockType.startsWith('trigger_')) return;

      const isSub =
        isSubAttachmentEdge({ sourceHandle, targetHandle }) ||
        tgtNode?.data.blockType === 'sub_env' ||
        tgtNode?.data.blockType === 'sub_creds' ||
        tgtNode?.data.blockType === 'sub_task';

      const alreadyExists = edgesRef.current.some(
        (e) =>
          e.source === source &&
          e.target === target &&
          (e.sourceHandle ?? null) === sourceHandle
      );
      if (alreadyExists) return;

      pushUndo();
      setEdges((eds) =>
        addEdge(
          {
            source,
            target,
            sourceHandle: isSub ? sourceHandle ?? 'sub-tasks' : sourceHandle,
            targetHandle: isSub ? targetHandle ?? 'sub-in' : targetHandle,
            type: 'pipelineEdge',
            animated: !isSub,
            style: isSub
              ? {
                  stroke: 'color-mix(in oklch, var(--muted-foreground) 72%, transparent)',
                  strokeWidth: 2,
                  strokeDasharray: '6 5',
                }
              : { stroke: 'var(--primary)', strokeWidth: 2.5 },
            data: {
              onInsertBetween: handleInsertBetweenPrompt,
              onDeleteEdge: handleDeleteEdge,
              isSubEdge: isSub,
            },
          },
          eds
        )
      );
      setDirty(true);
    },
    [handleDeleteEdge, handleInsertBetweenPrompt, pushUndo, setEdges]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      const start = connectingStartRef.current;
      // If user dragged or click-connected from a target handle to a source handle, normalize forward
      if (start?.handleType === 'target' && start.nodeId === connection.source) {
        connectNodesCleanly(
          connection.target,
          connection.source,
          connection.targetHandle ?? null,
          connection.sourceHandle ?? null
        );
      } else {
        connectNodesCleanly(
          connection.source,
          connection.target,
          connection.sourceHandle ?? null,
          connection.targetHandle ?? null
        );
      }
      connectingStartRef.current = null;
    },
    [connectNodesCleanly]
  );

  quickAddSubNodeRef.current = (hubId, subType, sourceHandle) => {
    const hub = nodesRef.current.find((n) => n.id === hubId);
    if (!hub) return;
    const siblingCount = edgesRef.current.filter(
      (e) => e.source === hubId && (e.sourceHandle ?? '') === sourceHandle
    ).length;
    const baseOffsetX =
      sourceHandle === 'sub-env' ? -60 : sourceHandle === 'sub-creds' ? 80 : 185 + siblingCount * 110;
    const newId = addBlockAtPosition(subType, {
      x: hub.position.x + baseOffsetX,
      y: hub.position.y + 160,
    });
    if (newId) {
      connectNodesCleanly(hubId, newId, sourceHandle, 'sub-in');
    }
  };

  const moveEdgeEndpoint = useCallback(
    (oldEdge: Edge, nextSource: string, nextTarget: string) => {
      if (!nextSource || !nextTarget || nextSource === nextTarget) return;
      const srcNode = nodesRef.current.find((n) => n.id === nextSource);
      const tgtNode = nodesRef.current.find((n) => n.id === nextTarget);
      if (srcNode?.data.blockType === 'post_action') return;
      if (tgtNode?.data.blockType.startsWith('trigger_')) return;

      const duplicate = edgesRef.current.some(
        (e) => e.id !== oldEdge.id && e.source === nextSource && e.target === nextTarget
      );
      if (duplicate) return;

      pushUndo();
      setEdges((eds) =>
        reconnectEdge(
          oldEdge,
          { source: nextSource, target: nextTarget, sourceHandle: null, targetHandle: null },
          eds
        ).map((e) => ({
          ...e,
          type: 'pipelineEdge',
          animated: true,
          style: { stroke: 'var(--primary)', strokeWidth: 2 },
          data: {
            onInsertBetween: handleInsertBetweenPrompt,
            onDeleteEdge: handleDeleteEdge,
          },
        }))
      );
      setDirty(true);
    },
    [handleDeleteEdge, handleInsertBetweenPrompt, pushUndo, setEdges]
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      if (!newConnection.source || !newConnection.target) return;
      moveEdgeEndpoint(oldEdge, newConnection.source, newConnection.target);
    },
    [moveEdgeEndpoint]
  );

  const handleQuickAddSelect = (type: BlockType) => {
    if (!quickAddState) return;
    const def = blockMap.get(type);
    if (!def) return;

    if (quickAddState.mode === 'after') {
      const newId = addBlockAtPosition(type, quickAddState.flowPosition);
      if (newId) {
        setEdges((eds) => [
          ...eds,
          {
            id: `e-${Date.now()}`,
            source: quickAddState.sourceNodeId,
            target: newId,
            type: 'pipelineEdge',
            animated: true,
            style: { stroke: 'var(--primary)', strokeWidth: 2.5 },
            data: {
              onInsertBetween: handleInsertBetweenPrompt,
              onDeleteEdge: handleDeleteEdge,
            },
          },
        ]);
      }
    } else {
      const src = nodesRef.current.find((n) => n.id === quickAddState.sourceNodeId);
      const tgt = nodesRef.current.find((n) => n.id === quickAddState.targetNodeId);
      const midPos =
        src && tgt
          ? {
              x: Math.round((src.position.x + tgt.position.x) / 2),
              y: Math.round((src.position.y + tgt.position.y) / 2),
            }
          : { x: 400, y: 180 };
      const newId = addBlockAtPosition(type, midPos);
      if (newId) {
        setEdges((eds) => [
          ...eds.filter((e) => e.id !== quickAddState.edgeId),
          {
            id: `e-${Date.now()}-a`,
            source: quickAddState.sourceNodeId,
            target: newId,
            type: 'pipelineEdge',
            animated: true,
            style: { stroke: 'var(--primary)', strokeWidth: 2.5 },
            data: {
              onInsertBetween: handleInsertBetweenPrompt,
              onDeleteEdge: handleDeleteEdge,
            },
          },
          {
            id: `e-${Date.now()}-b`,
            source: newId,
            target: quickAddState.targetNodeId,
            type: 'pipelineEdge',
            animated: true,
            style: { stroke: 'var(--primary)', strokeWidth: 2.5 },
            data: {
              onInsertBetween: handleInsertBetweenPrompt,
              onDeleteEdge: handleDeleteEdge,
            },
          },
        ]);
      }
    }
    setQuickAddState(null);
  };

  const handleTidyLayout = () => {
    pushUndo();
    setNodes((prev) => computeTidyLayout(prev, edgesRef.current));
    setDirty(true);
    setTimeout(() => {
      void rfInstance?.fitView({ padding: 0.25, duration: 350 });
    }, 40);
    showToast('Tidied pipeline layout');
  };

  const handleUpdateNode = (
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
                disabled: patch.disabled ?? n.data.disabled,
                onError: patch.onError ?? n.data.onError,
                whenBranch: patch.whenBranch ?? n.data.whenBranch,
                whenEnv: patch.whenEnv ?? n.data.whenEnv,
                stageEnvironment: patch.stageEnvironment ?? n.data.stageEnvironment,
                credentialsId: patch.credentialsId ?? n.data.credentialsId,
                credentialsVar: patch.credentialsVar ?? n.data.credentialsVar,
                notes: patch.notes ?? n.data.notes,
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
      const deployChoices = settings.deploymentEnvironments ?? [];
      const res = await baasApi.startRun(saved.id, targetMode, false, {
        branch: hasBranchRules ? sandboxBranch : undefined,
        targetEnv: deployChoices.length > 0 ? sandboxTargetEnv || deployChoices[0] : undefined,
      });
      setActiveRun(res.run);
      setRunHistory((prev) => [res.run, ...prev]);
      setConsoleOpen(true);
      subscribeToRunStream(res.run.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not start pipeline');
    }
  };

  const handleTestSingleNode = async (nodeId: string) => {
    setTestingNodeId(nodeId);
    try {
      const saved =
        dirty || !activePipelineId
          ? await handleSavePipeline()
          : pipelines.find((p) => p.id === activePipelineId) ?? null;
      if (!saved) return;
      const res = await baasApi.testSingleNode(saved.id, nodeId);
      setActiveRun(res.run);
      setRunHistory((prev) => [res.run, ...prev]);
      setConsoleOpen(true);
      if (res.run.status === 'running') {
        subscribeToRunStream(res.run.id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Step test failed');
    } finally {
      setTestingNodeId(null);
    }
  };
  testNodeRef.current = (id: string) => {
    void handleTestSingleNode(id);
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

  const toPipelineNode = (n: Node<PipelineFlowNodeData> | null): PipelineNode | null =>
    n
      ? {
          id: n.id,
          type: n.data.blockType,
          label: n.data.label,
          position: n.position,
          config: n.data.config,
          disabled: n.data.disabled,
          onError: n.data.onError,
          whenBranch: n.data.whenBranch,
          whenEnv: n.data.whenEnv,
          stageEnvironment: n.data.stageEnvironment,
          credentialsId: n.data.credentialsId,
          credentialsVar: n.data.credentialsVar,
          notes: n.data.notes,
        }
      : null;

  const extractNodeBranches = (n: Node<PipelineFlowNodeData>): string[] => {
    const out: string[] = [];
    if (n.data.whenBranch?.trim()) out.push(n.data.whenBranch.trim());
    if (n.data.blockType === 'trigger_git_poll') {
      const bp = typeof n.data.config?.branchPattern === 'string' ? n.data.config.branchPattern.trim() : '';
      if (bp) out.push(bp);
    } else if (n.data.blockType === 'trigger_multibranch') {
      const inc = typeof n.data.config?.branchIncludes === 'string' ? n.data.config.branchIncludes.trim() : '';
      if (inc && inc !== '*') {
        out.push(...inc.split(/[\s,]+/).filter(Boolean));
      }
    }
    return out;
  };

  const hasBranchRules = useMemo(
    () => nodes.some((n) => extractNodeBranches(n).length > 0),
    [nodes]
  );
  const deployEnvChoices = settings.deploymentEnvironments ?? [];
  const sandboxBranchOptions = useMemo(() => {
    const set = new Set<string>(['main', 'develop', 'release/1.0']);
    for (const n of nodes) {
      for (const b of extractNodeBranches(n)) {
        set.add(b.includes('*') ? b.replace('*', '1.0') : b);
      }
    }
    return Array.from(set);
  }, [nodes]);

  const selectedFlowNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedPipelineNode = toPipelineNode(selectedFlowNode);
  const modalFlowNode = nodes.find((n) => n.id === nodeModalId) ?? null;
  const modalPipelineNode = toPipelineNode(modalFlowNode);

  const findStageResultForNode = (n: PipelineNode | null): StageRunState | null => {
    if (!n || !activeRun) return null;
    return (
      activeRun.stages.find((s) => s.nodeId === n.id) ??
      activeRun.stages.find((s) => s.name === n.label.trim()) ??
      null
    );
  };

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand" title="CheyBuild — Build with Victory · Powered by Jenkins Core">
            <div className="brand-logo">
              <img src="/cheybuild-icon.png" alt="CheyBuild logo" />
            </div>
            <div className="brand-text">
              <div className="brand-title">CheyBuild</div>
              <div className="brand-sub">Build with Victory</div>
            </div>
          </div>

          <span className="topbar-sep" aria-hidden="true">/</span>

          <div className="pipeline-switcher" ref={pipelineMenuRef}>
            <input
              className="pipeline-name-inline"
              value={pipelineName}
              onChange={(e) => {
                setPipelineName(e.target.value);
                setDirty(true);
              }}
              placeholder="Untitled Pipeline"
              title="Click to rename pipeline"
            />
            <button
              type="button"
              className="pipeline-menu-trigger"
              onClick={() => setPipelineMenuOpen((v) => !v)}
              title="Switch, create, duplicate, import, or delete pipeline"
              aria-label="Pipeline Menu"
              aria-expanded={pipelineMenuOpen}
            >
              <ChevronDown size={14} />
            </button>

            {pipelineMenuOpen && (
              <div className="pipeline-popover" role="menu">
                <div className="popover-section-label">Pipelines ({pipelines.length})</div>
                <div className="popover-scroll">
                  {pipelines.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`popover-item ${p.id === activePipelineId ? 'active' : ''}`}
                      onClick={() => {
                        setPipelineMenuOpen(false);
                        void selectPipeline(p);
                      }}
                    >
                      <span className="popover-item-text">{p.name}</span>
                      {p.id === activePipelineId && <Check size={13} />}
                    </button>
                  ))}
                </div>
                <div className="popover-divider" />
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setPipelineMenuOpen(false);
                    void handleCreateNew();
                  }}
                >
                  <Plus size={13} /> <span>New Pipeline</span>
                </button>
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setPipelineMenuOpen(false);
                    void handleDuplicate();
                  }}
                >
                  <CopyPlus size={13} /> <span>Duplicate Pipeline</span>
                </button>
                <button
                  type="button"
                  className="popover-item"
                  onClick={() => {
                    setPipelineMenuOpen(false);
                    setImportModalOpen(true);
                  }}
                >
                  <FileCode size={13} /> <span>Import Jenkinsfile</span>
                </button>
                <div className="popover-divider" />
                <button
                  type="button"
                  className="popover-item danger"
                  disabled={pipelines.length <= 1}
                  onClick={() => {
                    setPipelineMenuOpen(false);
                    void handleDeleteCurrent();
                  }}
                >
                  <Trash2 size={13} /> <span>Delete Pipeline</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="topbar-actions">
          {targetMode === 'sandbox' && hasBranchRules && (
            <select
              className="select-input topbar-control"
              value={sandboxBranch}
              onChange={(e) => setSandboxBranch(e.target.value)}
              title="Simulated Git branch for when { branch } rules"
            >
              {sandboxBranchOptions.map((b) => (
                <option key={b} value={b}>
                  branch: {b}
                </option>
              ))}
            </select>
          )}

          {targetMode === 'sandbox' && deployEnvChoices.length > 0 && (
            <select
              className="select-input topbar-control"
              value={sandboxTargetEnv || deployEnvChoices[0]}
              onChange={(e) => setSandboxTargetEnv(e.target.value)}
              title="TARGET_ENV parameter for multi-environment promotion"
            >
              {deployEnvChoices.map((envName) => (
                <option key={envName} value={envName}>
                  env: {envName}
                </option>
              ))}
            </select>
          )}

          <select
            className="select-input topbar-control"
            value={targetMode}
            onChange={(e) => setTargetMode(e.target.value as RunTargetMode)}
            title="Choose execution runner"
          >
            <option value="sandbox">Local Sandbox</option>
            <option value="jenkins">Jenkins Core</option>
          </select>

          <button
            type="button"
            className="btn topbar-btn"
            onClick={() => setJenkinsModalOpen(true)}
            title="Configure Jenkins Core Server"
          >
            <Server
              size={13}
              style={{ color: jenkinsStatus?.connected ? 'var(--success)' : 'var(--warning)' }}
            />
            <span>
              {jenkinsStatus?.connected
                ? `Jenkins v${jenkinsStatus.jenkinsVersion ?? ''}`
                : 'Jenkins'}
            </span>
          </button>

          {jenkinsStatus?.connected && (
            <button
              type="button"
              className="btn topbar-btn"
              onClick={handleSyncJenkins}
              title="Push pipeline job to Jenkins Core"
            >
              <UploadCloud size={13} /> <span>Sync</span>
            </button>
          )}

          <button
            type="button"
            className={`btn topbar-btn ${dirty ? 'btn-save-dirty' : 'btn-ghost'}`}
            onClick={() => void handleSavePipeline()}
            disabled={saving}
            title={dirty ? 'Save unsaved changes' : 'All changes saved'}
          >
            <Save size={13} /> <span>{dirty ? 'Save*' : 'Saved'}</span>
          </button>

          <button
            type="button"
            className="btn btn-success topbar-btn"
            onClick={() => void handleRunPipeline()}
            disabled={compiled ? !compiled.valid : false}
          >
            <Play size={13} /> <span>Run Pipeline</span>
          </button>

          <button
            type="button"
            className="btn btn-icon-only"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`}
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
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
            background: 'var(--popover)',
            border: '1px solid var(--ring)',
            color: 'var(--popover-foreground)',
            padding: '8px 14px',
            borderRadius: 'var(--radius)',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          {toast}
        </div>
      )}

      <div className="workspace-body">
        <div className="canvas-column">
          <div
            className="canvas-wrapper"
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={onDrop}
          >
            <BlockPalette
              open={paletteOpen}
              categories={categories}
              blocks={blocks}
              templates={templates}
              onQuickAddBlock={(type) => {
                const selected = nodes.find((n) => n.id === selectedNodeId);
                if (selected && selected.data.blockType !== 'post_action') {
                  const newId = addBlockAtPosition(type, {
                    x: selected.position.x + 280,
                    y: selected.position.y,
                  });
                  if (newId) {
                    setEdges((eds) => [
                      ...eds,
                      {
                        id: `e-${Date.now()}`,
                        source: selected.id,
                        target: newId,
                        type: 'pipelineEdge',
                        animated: true,
                        style: { stroke: 'var(--primary)', strokeWidth: 2.5 },
                        data: {
                          onInsertBetween: handleInsertBetweenPrompt,
                          onDeleteEdge: handleDeleteEdge,
                        },
                      },
                    ]);
                  }
                } else {
                  const x = 140 + nodes.length * 40;
                  const y = 160 + (nodes.length % 3) * 60;
                  addBlockAtPosition(type, { x, y });
                }
              }}
              onLoadTemplate={(tpl) => {
                setPipelineName(tpl.name);
                applyGraphToCanvas(tpl.graph, blockMap);
                setDirty(true);
                setPaletteOpen(false);
                showToast(`Loaded "${tpl.name}" template`);
              }}
              onClose={() => setPaletteOpen(false)}
            />

            {nodes.length === 0 && (
              <>
                <div className="canvas-empty-cta">
                  <button
                    type="button"
                    className="canvas-empty-cta-btn"
                    onClick={() => setPaletteOpen(true)}
                    title="Add first block"
                  >
                    <Plus size={26} />
                  </button>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Add first pipeline step...
                  </div>
                </div>
                <div className="canvas-empty-hint">
                  Click <strong>+ Add Block</strong> or choose a starter template to get started
                </div>
              </>
            )}
            {initialLoaded && (
            <ReactFlow
              colorMode={theme}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              minZoom={0.15}
              maxZoom={2.5}
              connectionMode={ConnectionMode.Loose}
              connectionRadius={35}
              reconnectRadius={18}
              edgesReconnectable={!canvasLocked}
              connectionLineStyle={{ stroke: 'var(--primary)', strokeWidth: 2 }}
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
              onReconnect={onReconnect}
              onReconnectStart={(_e, edge, handleType) => {
                reconnectingEdgeRef.current = { edge, handleType };
              }}
              onReconnectEnd={(event, edge, handleType, connectionState) => {
                const reconnecting = reconnectingEdgeRef.current;
                reconnectingEdgeRef.current = null;
                if (connectionState?.isValid || !reconnecting) return;

                const clientEvent = 'changedTouches' in event ? event.changedTouches[0] : event;
                const elemUnderPointer = document.elementFromPoint(
                  clientEvent.clientX,
                  clientEvent.clientY
                ) as HTMLElement | null;
                const nodeEl = elemUnderPointer?.closest('.react-flow__node[data-id]') as
                  | HTMLElement
                  | null;
                const droppedNodeId = nodeEl?.getAttribute('data-id');

                if (droppedNodeId) {
                  // handleType is the anchor handle that stayed fixed (opposite of the dragged endpoint)
                  if (handleType === 'source' && droppedNodeId !== edge.source) {
                    moveEdgeEndpoint(edge, edge.source, droppedNodeId);
                  } else if (handleType === 'target' && droppedNodeId !== edge.target) {
                    moveEdgeEndpoint(edge, droppedNodeId, edge.target);
                  }
                }
              }}
              onClickConnectStart={(_e, params) => {
                if (params.nodeId && params.handleType) {
                  connectingStartRef.current = {
                    nodeId: params.nodeId,
                    handleType: params.handleType,
                  };
                }
              }}
              onConnectStart={(_e, params) => {
                if (params.nodeId && params.handleType) {
                  connectingStartRef.current = {
                    nodeId: params.nodeId,
                    handleType: params.handleType,
                  };
                } else {
                  connectingStartRef.current = null;
                }
              }}
              onConnectEnd={(event, connectionState) => {
                const start = connectingStartRef.current;
                connectingStartRef.current = null;
                if (reconnectingEdgeRef.current) return;
                if (!start || !rfInstance) return;
                if (connectionState?.isValid) return;

                const clientEvent = 'changedTouches' in event ? event.changedTouches[0] : event;
                const elemUnderPointer = document.elementFromPoint(
                  clientEvent.clientX,
                  clientEvent.clientY
                ) as HTMLElement | null;
                const nodeEl = elemUnderPointer?.closest('.react-flow__node[data-id]') as
                  | HTMLElement
                  | null;
                const droppedNodeId = nodeEl?.getAttribute('data-id');

                if (droppedNodeId && droppedNodeId !== start.nodeId) {
                  if (start.handleType === 'source') {
                    connectNodesCleanly(start.nodeId, droppedNodeId);
                  } else {
                    connectNodesCleanly(droppedNodeId, start.nodeId);
                  }
                  return;
                }

                if (
                  start.handleType === 'source' &&
                  elemUnderPointer?.classList.contains('react-flow__pane')
                ) {
                  const flowPosition = rfInstance.screenToFlowPosition({
                    x: clientEvent.clientX,
                    y: clientEvent.clientY,
                  });
                  setQuickAddState({
                    mode: 'after',
                    sourceNodeId: start.nodeId,
                    screenX: clientEvent.clientX,
                    screenY: clientEvent.clientY,
                    flowPosition,
                  });
                }
              }}
              onNodeClick={(_e, node) => {
                setSelectedNodeId(node.id);
                setInspectorTab('block');
                setInspectorOpen(true);
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setInspectorOpen(false);
              }}
              onNodeDoubleClick={(_e, node) => {
                setSelectedNodeId(node.id);
                setNodeModalId(node.id);
              }}
              onInit={setRfInstance}
              fitView
              fitViewOptions={{ padding: 0.25 }}
            >
              <FlowInternalsSync
                revision={graphRevision}
                nodeIdsKey={nodes.map((n) => n.id).join(',')}
              />
              <Background color="var(--border)" gap={18} />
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
              <Panel position="top-left" style={{ margin: '14px 0 0 14px' }}>
                {!paletteOpen && (
                  <button
                    type="button"
                    className="n8n-plus-trigger"
                    onClick={() => setPaletteOpen(true)}
                    title="Add Blocks & Templates"
                    aria-label="Open Blocks & Templates Drawer"
                  >
                    <Plus size={18} />
                    <span>Add Block</span>
                  </button>
                )}
              </Panel>
              <Panel
                position="top-right"
                style={{
                  margin: `14px ${inspectorOpen ? 474 : 14}px 0 0`,
                  transition: 'margin 0.2s ease',
                }}
              >
                <div className="canvas-toolbar-pill">
                  <button
                    type="button"
                    className="toolbar-pill-btn"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    title="Undo (Cmd+Z)"
                    aria-label="Undo"
                  >
                    <Undo2 size={13} />
                  </button>
                  <button
                    type="button"
                    className="toolbar-pill-btn"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    title="Redo (Cmd+Shift+Z)"
                    aria-label="Redo"
                  >
                    <Redo2 size={13} />
                  </button>
                  <span className="toolbar-pill-sep" />
                  <button
                    type="button"
                    className="toolbar-pill-btn"
                    onClick={handleTidyLayout}
                    title="Auto-align blocks neatly (Tidy Up)"
                  >
                    <Wand2 size={13} /> <span>Tidy Up</span>
                  </button>
                  <button
                    type="button"
                    className="toolbar-pill-btn"
                    onClick={handleBackToPipeline}
                    title="Center / Back to Pipeline"
                  >
                    <LocateFixed size={13} /> <span>Fit</span>
                  </button>
                  <span className="toolbar-pill-sep" />
                  <button
                    type="button"
                    className={`toolbar-pill-btn ${inspectorOpen && inspectorTab === 'settings' ? 'active' : ''}`}
                    onClick={() => {
                      if (inspectorOpen && inspectorTab === 'settings') {
                        setInspectorOpen(false);
                      } else {
                        setInspectorTab('settings');
                        setInspectorOpen(true);
                      }
                    }}
                    title="Pipeline Agent & Environment Settings"
                  >
                    <Settings size={13} /> <span>Settings</span>
                  </button>
                  <button
                    type="button"
                    className={`toolbar-pill-btn ${inspectorOpen && inspectorTab === 'code' ? 'active' : ''}`}
                    onClick={() => {
                      if (inspectorOpen && inspectorTab === 'code') {
                        setInspectorOpen(false);
                      } else {
                        setInspectorTab('code');
                        setInspectorOpen(true);
                      }
                    }}
                    title="Preview Generated Jenkinsfile & XML"
                  >
                    <Code2 size={13} /> <span>Jenkinsfile</span>
                  </button>
                </div>
              </Panel>
              {showMiniMap && (
                <MiniMap
                  pannable
                  zoomable
                  maskColor="color-mix(in oklch, var(--background) 76%, transparent)"
                  nodeColor="var(--primary)"
                  style={{
                    width: 144,
                    height: 88,
                    background: 'var(--card)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    margin: `0 ${inspectorOpen ? 474 : 14}px 30px 0`,
                    transition: 'margin 0.2s ease',
                  }}
                />
              )}
              <Panel
                position="bottom-right"
                style={{
                  margin: `0 ${inspectorOpen ? 474 : 14}px ${showMiniMap ? 122 : 30}px 0`,
                  transition: 'margin 0.2s ease',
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
            )}

            <InspectorPanel
              open={inspectorOpen}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onClose={() => setInspectorOpen(false)}
              selectedNode={selectedPipelineNode}
              blockDefinition={selectedPipelineNode ? blockMap.get(selectedPipelineNode.type) ?? null : null}
              stageResult={findStageResultForNode(selectedPipelineNode)}
              testingNode={Boolean(selectedPipelineNode && testingNodeId === selectedPipelineNode.id)}
              settings={settings}
              compiled={compiled}
              onUpdateNode={handleUpdateNode}
              onTestNode={(id) => void handleTestSingleNode(id)}
              onOpenNodeModal={(id) => setNodeModalId(id)}
              onUpdateSettings={(next) => {
                setSettings(next);
                setDirty(true);
              }}
              onSelectNode={(id) => {
                setSelectedNodeId(id);
                setInspectorTab('block');
                setInspectorOpen(true);
              }}
            />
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
      </div>

      {quickAddState && (
        <QuickAddMenu
          x={quickAddState.screenX}
          y={quickAddState.screenY}
          title={
            quickAddState.mode === 'between'
              ? 'Insert Block Between Steps'
              : 'Add Next Pipeline Block'
          }
          blocks={blocks}
          onSelect={handleQuickAddSelect}
          onClose={() => setQuickAddState(null)}
        />
      )}

      <NodeDetailModal
        node={modalPipelineNode}
        definition={modalPipelineNode ? blockMap.get(modalPipelineNode.type) ?? null : null}
        stageResult={findStageResultForNode(modalPipelineNode)}
        testing={Boolean(modalPipelineNode && testingNodeId === modalPipelineNode.id)}
        onUpdateNode={handleUpdateNode}
        onTestNode={(id) => void handleTestSingleNode(id)}
        onClose={() => setNodeModalId(null)}
      />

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
