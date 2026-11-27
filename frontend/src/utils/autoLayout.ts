import { Edge, Node } from '@xyflow/react';
import { PipelineFlowNodeData } from '../components/PipelineNodeCard';

/**
 * Arranges nodes left-to-right into clean topological columns (n8n "Tidy Up" style),
 * centering parallel branches vertically within each column.
 */
export function computeTidyLayout(
  nodes: Node<PipelineFlowNodeData>[],
  edges: Edge[]
): Node<PipelineFlowNodeData>[] {
  if (nodes.length === 0) return nodes;

  const nodeIds = new Set(nodes.map((n) => n.id));
  const inDegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target) {
      adj.get(e.source)!.push(e.target);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const waves: Node<PipelineFlowNodeData>[][] = [];
  let queue = nodes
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
      .map((id) => nodes.find((n) => n.id === id)!)
      .filter(Boolean)
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  }

  // Append any cyclic leftover nodes in a final column
  const leftovers = nodes.filter((n) => !placed.has(n.id));
  if (leftovers.length > 0) waves.push(leftovers);

  const COL_GAP = 340;
  const ROW_GAP = 140;
  const START_X = 60;
  const CENTER_Y = 200;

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

  return nodes.map((n) => ({
    ...n,
    position: newPositions.get(n.id) ?? n.position,
  }));
}
