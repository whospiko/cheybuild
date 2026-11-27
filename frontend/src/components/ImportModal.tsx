import { useState } from 'react';
import { FileCode, X } from 'lucide-react';
import { baasApi } from '../api/client';
import { PipelineGraph } from '../types';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportGraph: (graph: PipelineGraph) => void;
}

const SAMPLE_JENKINSFILE = `pipeline {
    agent any
    stages {
        stage('Download Code') {
            steps {
                git branch: 'main', url: 'https://github.com/octocat/Hello-World.git'
            }
        }
        stage('Run Tests') {
            steps {
                sh 'npm test'
            }
        }
        stage('Save Build') {
            steps {
                archiveArtifacts artifacts: 'dist/**', allowEmptyArchive: true
            }
        }
    }
}`;

export function ImportModal({ open, onClose, onImportGraph }: ImportModalProps) {
  const [text, setText] = useState(SAMPLE_JENKINSFILE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleImport = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await baasApi.importJenkinsfile(text);
      onImportGraph(res.graph);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse Jenkinsfile');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileCode size={18} style={{ color: 'var(--primary)' }} />
            <h3 style={{ margin: 0, fontSize: 15 }}>Import Existing Jenkinsfile</h3>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="tip-box">
          Paste an existing Declarative <code>Jenkinsfile</code> below and our BaaS will convert it
          into visual drag-and-drop blocks!
        </div>

        <textarea
          className="textarea-input w-full"
          rows={13}
          style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        {error && (
          <div className="diag-item diag-error" style={{ marginTop: 8 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleImport} disabled={loading}>
            {loading ? 'Converting...' : 'Convert to Visual Blocks'}
          </button>
        </div>
      </div>
    </div>
  );
}
