import { BaseEdge, EdgeLabelRenderer, EdgeProps, getBezierPath } from '@xyflow/react';
import { Plus, X } from 'lucide-react';

export interface PipelineEdgeData extends Record<string, unknown> {
  onInsertBetween?: (edgeId: string, source: string, target: string, clientX: number, clientY: number) => void;
  onDeleteEdge?: (edgeId: string) => void;
}

export function PipelineEdgeLine({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  data,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edgeData = (data ?? {}) as PipelineEdgeData;
  const wireDistance = Math.hypot(targetX - sourceX, targetY - sourceY);
  const showControls = Boolean(selected || wireDistance >= 75);

  return (
    <>
      <BaseEdge path={edgePath} markerEnd={markerEnd} style={style} />
      {showControls && (
        <EdgeLabelRenderer>
          <div
            className={`edge-action-pill nodrag nopan ${selected ? 'selected' : ''}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
          <button
            type="button"
            className="edge-btn edge-btn-add"
            title="Insert block between these steps"
            onClick={(e) => {
              e.stopPropagation();
              edgeData.onInsertBetween?.(id, source, target, e.clientX, e.clientY);
            }}
          >
            <Plus size={11} />
          </button>
          <button
            type="button"
            className="edge-btn edge-btn-del"
            title="Disconnect wire"
            onClick={(e) => {
              e.stopPropagation();
              edgeData.onDeleteEdge?.(id);
            }}
          >
            <X size={10} />
          </button>
        </div>
      </EdgeLabelRenderer>
      )}
    </>
  );
}
