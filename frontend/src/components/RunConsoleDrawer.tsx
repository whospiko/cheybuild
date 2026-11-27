import { useEffect, useRef } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { PipelineRunRecord } from '../types';

interface RunConsoleDrawerProps {
  open: boolean;
  onToggleOpen: () => void;
  activeRun: PipelineRunRecord | null;
  history: PipelineRunRecord[];
  onSelectRun: (run: PipelineRunRecord) => void;
  onStopRun: (runId: string) => void;
}

export function RunConsoleDrawer({
  open,
  onToggleOpen,
  activeRun,
  history,
  onSelectRun,
  onStopRun,
}: RunConsoleDrawerProps) {
  const logsRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (logsRef.current) {
      logsRef.current.scrollTop = logsRef.current.scrollHeight;
    }
  }, [activeRun?.logs]);

  const statusBadge = (status?: PipelineRunRecord['status']) => {
    switch (status) {
      case 'running':
      case 'queued':
        return <span className="badge badge-blue">Running</span>;
      case 'success':
        return <span className="badge badge-green">Success</span>;
      case 'failed':
        return <span className="badge badge-red">Failed</span>;
      case 'aborted':
        return <span className="badge badge-amber">Aborted</span>;
      default:
        return <span className="badge badge-blue">Idle</span>;
    }
  };

  return (
    <div className="console-drawer">
      <div className="console-header" onClick={onToggleOpen}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Terminal size={14} />
          <strong>Execution Console</strong>
          {activeRun && (
            <>
              {statusBadge(activeRun.status)}
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Mode: {activeRun.targetMode === 'jenkins' ? 'Jenkins Core' : 'Local Sandbox'}
              </span>
              {activeRun.durationMs !== undefined && (
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {(activeRun.durationMs / 1000).toFixed(1)}s
                </span>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} onClick={(e) => e.stopPropagation()}>
          {history.length > 0 && (
            <select
              className="select-input"
              style={{ padding: '3px 7px', fontSize: 11 }}
              value={activeRun?.id ?? ''}
              onChange={(e) => {
                const found = history.find((r) => r.id === e.target.value);
                if (found) onSelectRun(found);
              }}
            >
              {history.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.startedAt).toLocaleTimeString()} · {r.targetMode} · {r.status}
                </option>
              ))}
            </select>
          )}

          {activeRun?.jenkinsBuildUrl && (
            <a
              href={activeRun.jenkinsBuildUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={12} /> Jenkins #{activeRun.jenkinsBuildNumber}
            </a>
          )}

          {activeRun?.status === 'running' && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => onStopRun(activeRun.id)}
            >
              <Square size={11} /> Stop
            </button>
          )}

          <button type="button" className="btn btn-sm btn-ghost" onClick={onToggleOpen}>
            {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="console-body">
          {!activeRun ? (
            <div style={{ color: 'var(--text-secondary)', padding: 12 }}>
              Click <strong>Run Pipeline</strong> above to execute your drag-and-drop pipeline in
              Local Sandbox mode or on your connected Jenkins Core server.
            </div>
          ) : (
            <>
              <div className="stage-pills">
                {activeRun.stages.map((st) => (
                  <div key={st.id} className="stage-pill">
                    {st.status === 'running' && <Loader2 size={12} style={{ color: 'var(--primary)' }} />}
                    {st.status === 'success' && <CheckCircle2 size={12} style={{ color: 'var(--success)' }} />}
                    {st.status === 'failed' && <XCircle size={12} style={{ color: 'var(--danger)' }} />}
                    <span>{st.name}</span>
                    {st.durationMs !== undefined && (
                      <span style={{ color: 'var(--text-muted)' }}>
                        {(st.durationMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <pre ref={logsRef} className="console-logs">
                {activeRun.logs || 'Waiting for output...'}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
