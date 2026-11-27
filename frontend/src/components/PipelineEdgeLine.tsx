import { BaseEdge, EdgeLabelRenderer, EdgeProps, getBezierPath } from '@xyflow/react';
import { Plus, X } from 'lucide-react';

export interface PipelineEdgeData extends Record<string, unknown> {
  isSubEdge?: boolean;
  subRoleLabel?: string;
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
  const isSub = Boolean(edgeData.isSubEdge);
  const wireDistance = Math.hypot(targetX - sourceX, targetY - sourceY);
  const showControls = isSub ? Boolean(selected) : Boolean(selected || wireDistance >= 75);

  const effectiveStyle = isSub
    ? {
        stroke: 'color-mix(in oklch, var(--muted-foreground) 72%, transparent)',
        strokeWidth: 2,
        strokeDasharray: '6 5',
        ...(style ?? {}),
      }
    : style;

  return (
    <>
      <BaseEdge path={edgePath} markerEnd={markerEnd} style={effectiveStyle} />
      {showControls && (
        <EdgeLabelRenderer>
          <div
            className={`edge-action-pill nodrag nopan ${selected ? 'selected' : ''}`}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {!isSub && (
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
            )}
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
