import { Edge, Node } from '@xyflow/react';
import { PipelineFlowNodeData } from '../components/PipelineNodeCard';

const SUB_TYPES = new Set(['sub_env', 'sub_creds', 'sub_task']);

/**
 * Arranges flow nodes left-to-right into clean topological columns (n8n "Tidy Up" style),
 * and neatly fans attached circular sub-nodes directly beneath their parent Hub node.
 */
export function computeTidyLayout(
  nodes: Node<PipelineFlowNodeData>[],
  edges: Edge[]
): Node<PipelineFlowNodeData>[] {
  if (nodes.length === 0) return nodes;

  const subIds = new Set(nodes.filter((n) => SUB_TYPES.has(n.data.blockType)).map((n) => n.id));
  const flowNodes = nodes.filter((n) => !subIds.has(n.id));
  const flowIds = new Set(flowNodes.map((n) => n.id));

  const inDegree = new Map<string, number>(flowNodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(flowNodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (flowIds.has(e.source) && flowIds.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const waves: Node<PipelineFlowNodeData>[][] = [];
  let queue = flowNodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);

  const placed = new Set<string>();

  while (queue.length > 0) {
    waves.push(queue);
    const nextIds: string[] = [];
    for (const n of queue) {
      placed.add(n.id);
      for (const target of adj.get(n.id) ?? []) {
        const deg = (inDegree.get(target) ?? 0) - 1;
        inDegree.set(target, deg);
        if (deg === 0) nextIds.push(target);
      }
    }
    queue = nextIds
      .map((id) => flowNodes.find((n) => n.id === id)!)
      .filter(Boolean)
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  }

  const leftovers = flowNodes.filter((n) => !placed.has(n.id));
  if (leftovers.length > 0) waves.push(leftovers);

  const COL_GAP = 300;
  const ROW_GAP = 165;
  const START_X = 80;
  const CENTER_Y = 170;

  const newPositions = new Map<string, { x: number; y: number }>();
  waves.forEach((wave, colIdx) => {
    const totalHeight = (wave.length - 1) * ROW_GAP;
    const topY = CENTER_Y - totalHeight / 2;
    wave.forEach((node, rowIdx) => {
      newPositions.set(node.id, {
        x: START_X + colIdx * COL_GAP,
        y: Math.round(topY + rowIdx * ROW_GAP),
      });
    });
  });

  // Group attached circular sub-nodes cleanly beneath their parent hub
  const childrenByParent = new Map<string, Node<PipelineFlowNodeData>[]>();
  for (const e of edges) {
    let parentId: string | null = null;
    let subId: string | null = null;
    if (subIds.has(e.target) && !subIds.has(e.source)) {
      parentId = e.source;
      subId = e.target;
    } else if (subIds.has(e.source) && !subIds.has(e.target)) {
      parentId = e.target;
      subId = e.source;
    }
    if (!parentId || !subId) continue;
    const subNode = nodes.find((n) => n.id === subId);
    if (!subNode) continue;
    const list = childrenByParent.get(parentId) ?? [];
    if (!list.some((x) => x.id === subNode.id)) list.push(subNode);
    childrenByParent.set(parentId, list);
  }

  for (const [parentId, subs] of childrenByParent.entries()) {
    const pPos = newPositions.get(parentId) ?? { x: START_X, y: CENTER_Y };
    const subGap = 136;
    const hubCenterX = pPos.x + 120;
    const startSubX = hubCenterX - ((subs.length - 1) * subGap) / 2 - 39;
    subs.forEach((sub, i) => {
      newPositions.set(sub.id, {
        x: Math.round(startSubX + i * subGap),
        y: pPos.y + 170,
      });
    });
  }

  return nodes.map((n) => ({
    ...n,
    position: newPositions.get(n.id) ?? n.position,
  }));
}
