import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Server, X, XCircle } from 'lucide-react';
import { baasApi } from '../api/client';
import { JenkinsStatusResponse } from '../types';

interface JenkinsModalProps {
  open: boolean;
  onClose: () => void;
  onStatusChange: (status: JenkinsStatusResponse) => void;
}

export function JenkinsModal({ open, onClose, onStatusChange }: JenkinsModalProps) {
  const [url, setUrl] = useState('http://localhost:8080');
  const [username, setUsername] = useState('admin');
  const [token, setToken] = useState('');
  const [maskedExisting, setMaskedExisting] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<JenkinsStatusResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    Promise.all([baasApi.getJenkinsConfig(), baasApi.getJenkinsStatus()])
      .then(([cfgRes, statusRes]) => {
        if (cfgRes.config) {
          setUrl(cfgRes.config.url);
          setUsername(cfgRes.config.username);
          setMaskedExisting(cfgRes.config.maskedToken);
        }
        setTestResult(statusRes);
      })
      .catch(() => undefined);
  }, [open]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setError('');
    try {
      const res = await baasApi.testJenkinsConfig(
        token.trim() ? { url, username, token } : undefined
      );
      setTestResult(res);
      onStatusChange(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!url.trim() || !username.trim() || !token.trim()) {
      setError('Please enter URL, username, and API token (or password) to save.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await baasApi.saveJenkinsConfig({ url, username, token });
      const status = await baasApi.getJenkinsStatus();
      setTestResult(status);
      onStatusChange(status);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Jenkins config');
    } finally {
      setSaving(false);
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
            <Server size={18} style={{ color: 'var(--primary)' }} />
            <h3 style={{ margin: 0, fontSize: 15 }}>Jenkins Core Connection</h3>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="tip-box">
          Connect to a running Jenkins Core server (like our included{' '}
          <code>docker compose up</code> Jenkins Core container on{' '}
          <code>http://localhost:8080</code> with <code>admin / admin123</code>), or use built-in{' '}
          <strong>Sandbox Mode</strong> anytime without Jenkins!
        </div>

        <div className="field-group">
          <label className="field-label">Jenkins Core URL</label>
          <input
            className="text-input w-full"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:8080"
          />
        </div>

        <div className="field-group">
          <label className="field-label">Username</label>
          <input
            className="text-input w-full"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin"
          />
        </div>

        <div className="field-group">
          <label className="field-label">API Token or Password</label>
          <input
            type="password"
            className="text-input w-full"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={maskedExisting ? `Saved: ${maskedExisting} (enter to replace)` : 'admin123'}
          />
          <div className="field-help">
            In Jenkins: User Menu → Configure → API Token → Add new Token.
          </div>
        </div>

        {error && (
          <div className="diag-item diag-error" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        {testResult && (
          <div
            className={`diag-item ${testResult.connected ? '' : 'diag-warning'}`}
            style={{
              background: testResult.connected
                ? 'color-mix(in oklch, var(--chart-4) 15%, transparent)'
                : undefined,
              border: testResult.connected
                ? '1px solid color-mix(in oklch, var(--chart-4) 40%, transparent)'
                : undefined,
              color: testResult.connected ? 'var(--chart-4)' : undefined,
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              {testResult.connected ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
              {testResult.connected
                ? `Connected to Jenkins Core v${testResult.jenkinsVersion ?? 'unknown'}`
                : `Not connected: ${testResult.error ?? 'Unreachable'}`}
            </div>
            {testResult.connected && (
              <div style={{ marginTop: 4, fontSize: 11 }}>
                Executors: {testResult.numExecutors ?? '?'} · Missing recommended plugins:{' '}
                {testResult.missingRecommendedPlugins?.length
                  ? testResult.missingRecommendedPlugins.join(', ')
                  : 'None (all ready!)'}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={handleTest} disabled={testing}>
            <RefreshCw size={13} /> {testing ? 'Testing...' : 'Test Connection'}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save & Connect'}
          </button>
        </div>
      </div>
    </div>
  );
}
