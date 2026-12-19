import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Unlink,
  X,
} from 'lucide-react';
import {
  GITHUB_TOKEN_CREATE_URL,
  formatSyncTimestamp,
  type GitHubSyncConfig,
} from '../utils/githubSync';

export interface GitHubSyncState {
  status: 'idle' | 'syncing' | 'synced' | 'error';
  dirty: boolean;
  errorMessage?: string;
}

interface GitHubSyncModalProps {
  open: boolean;
  config: GitHubSyncConfig;
  syncState: GitHubSyncState;
  onClose: () => void;
  onConnectAndSave: (token: string, gistId: string, autoSync: boolean) => Promise<boolean>;
  onConnectAndLoad: (token: string, gistId: string, autoSync: boolean) => Promise<boolean>;
  onSaveNow: () => Promise<boolean>;
  onLoadNow: () => Promise<boolean>;
  onToggleAutoSync: (enabled: boolean) => void;
  onDisconnect: () => void;
}

export function GitHubSyncModal({
  open,
  config,
  syncState,
  onClose,
  onConnectAndSave,
  onConnectAndLoad,
  onSaveNow,
  onLoadNow,
  onToggleAutoSync,
  onDisconnect,
}: GitHubSyncModalProps) {
  const [tokenInput, setTokenInput] = useState(config.token);
  const [gistIdInput, setGistIdInput] = useState(config.gistId);
  const [autoSyncInput, setAutoSyncInput] = useState(config.autoSync);
  const [showToken, setShowToken] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localError, setLocalError] = useState('');

  const isConnected = Boolean(config.token.trim());
  const isBusy = syncState.status === 'syncing';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isBusy, onClose]);

  if (!open) return null;

  const displayedError = localError || syncState.errorMessage || '';
  const lastSyncLabel = formatSyncTimestamp(config.lastSyncedAt);

  const handleConnectSave = async () => {
    setLocalError('');
    if (!tokenInput.trim()) {
      setLocalError('Cole o token do GitHub (começa com ghp_ ou github_pat_).');
      return;
    }
    const ok = await onConnectAndSave(tokenInput.trim(), gistIdInput.trim(), autoSyncInput);
    if (ok) onClose();
  };

  const handleConnectLoad = async () => {
    setLocalError('');
    if (!tokenInput.trim()) {
      setLocalError('Cole o token do GitHub para buscar seu backup privado.');
      return;
    }
    const ok = await onConnectAndLoad(tokenInput.trim(), gistIdInput.trim(), autoSyncInput);
    if (ok) onClose();
  };

  return (
    <div
      className="no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-sync-modal-title"
      onClick={() => {
        if (!isBusy) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(2px)',
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        className="card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: 22,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'var(--brand-soft)',
                color: 'var(--brand)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Cloud size={18} />
            </div>
            <div>
              <h2 id="github-sync-modal-title" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                Salvar na Nuvem (GitHub Gist Privado)
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Lock size={11} />
                <span>Seus dados ficam em um Gist secreto, visível apenas na sua conta GitHub.</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Fechar"
          >
            <X size={16} />
          </button>
        </div>

        {displayedError && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 10,
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              fontSize: 12.5,
            }}
          >
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{displayedError}</span>
          </div>
        )}

        {isConnected ? (
          <>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span className="pill pill-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Check size={12} /> Conectado{config.username ? ` (@${config.username})` : ''}
                </span>
                {lastSyncLabel && (
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                    Último salvamento: <strong className="mono">{lastSyncLabel}</strong>
                  </span>
                )}
              </div>

              {config.gistUrl && (
                <a
                  href={config.gistUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: 'var(--brand)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontWeight: 500,
                    fontSize: 12,
                  }}
                >
                  <ExternalLink size={12} /> Abrir Gist privado no GitHub
                </a>
              )}
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: 12.5 }}>Salvar automaticamente no GitHub</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Envia suas alterações para o Gist privado após cada edição e carrega a versão mais recente ao abrir o site em qualquer computador.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.autoSync}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
                style={{ accentColor: 'var(--brand)', width: 16, height: 16, cursor: 'pointer', flexShrink: 0 }}
              />
            </label>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isBusy}
                onClick={async () => {
                  const ok = await onSaveNow();
                  if (ok) onClose();
                }}
              >
                {isBusy ? <Loader2 size={15} className="spin" /> : <CloudUpload size={15} />}
                <span>Salvar no GitHub agora</span>
              </button>

              <button
                type="button"
                className="btn"
                disabled={isBusy}
                onClick={async () => {
                  const ok = await onLoadNow();
                  if (ok) onClose();
                }}
              >
                <CloudDownload size={15} />
                <span>Carregar do GitHub</span>
              </button>

              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={isBusy}
                onClick={() => {
                  if (
                    window.confirm(
                      'Desconectar este navegador do GitHub? Seus dados continuam salvos aqui e no Gist privado.',
                    )
                  ) {
                    onDisconnect();
                    setTokenInput('');
                    setGistIdInput('');
                  }
                }}
                style={{ marginLeft: 'auto' }}
              >
                <Unlink size={14} />
                <span>Desconectar</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <strong style={{ color: 'var(--text-primary)' }}>Configuração rápida (1 única vez):</strong>
              <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <li>
                  Clique no botão abaixo para abrir o GitHub já com a permissão <code>gist</code> marcada.
                </li>
                <li>
                  Role até o final da página do GitHub, clique em <strong>Generate token</strong> e copie o código gerado.
                </li>
                <li>Cole o código abaixo e clique em <strong>Conectar e Salvar Dados Atuais</strong>.</li>
              </ol>
              <div
                style={{
                  marginTop: 2,
                  paddingTop: 8,
                  borderTop: '1px dashed var(--border-subtle)',
                }}
              >
                <strong style={{ color: 'var(--text-primary)' }}>Em outro computador?</strong> Cole o{' '}
                <strong>mesmo token</strong> e clique em <strong>Carregar do GitHub</strong>. Os dados da
                nuvem serão baixados e passarão a ser os mesmos em todos os computadores. Se perder o token,
                gere um novo: o backup é encontrado automaticamente. Guarde o token em um gerenciador de
                senhas.
              </div>
              <div>
                <a
                  href={GITHUB_TOKEN_CREATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                  style={{ display: 'inline-flex', textDecoration: 'none' }}
                >
                  <KeyRound size={13} />
                  <span>Gerar token no GitHub (permissão gist)</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>

            <label className="field-label">
              Token do GitHub (Personal Access Token)
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type={showToken ? 'text' : 'password'}
                  className="input mono"
                  placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                  value={tokenInput}
                  onChange={(e) => {
                    setTokenInput(e.target.value);
                    if (localError) setLocalError('');
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => setShowToken((v) => !v)}
                  title={showToken ? 'Ocultar token' : 'Mostrar token'}
                  aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                >
                  {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                O token fica salvo apenas no seu navegador e conversa diretamente com a API oficial do GitHub.
              </span>
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              <span>Salvar automaticamente no GitHub após cada alteração</span>
              <input
                type="checkbox"
                checked={autoSyncInput}
                onChange={(e) => setAutoSyncInput(e.target.checked)}
                style={{ accentColor: 'var(--brand)', width: 16, height: 16, cursor: 'pointer' }}
              />
            </label>

            <div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ fontSize: 11.5, padding: '4px 8px' }}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                {showAdvanced ? 'Ocultar opção avançada' : 'Avançado: informar ID de Gist existente (opcional)'}
              </button>
              {showAdvanced && (
                <label className="field-label" style={{ marginTop: 8 }}>
                  ID do Gist (deixe vazio para detectar ou criar automaticamente)
                  <input
                    type="text"
                    className="input mono"
                    placeholder="Detecção automática"
                    value={gistIdInput}
                    onChange={(e) => setGistIdInput(e.target.value)}
                    spellCheck={false}
                  />
                </label>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
              <button
                type="button"
                className="btn"
                disabled={isBusy}
                onClick={handleConnectSave}
                title="Use no computador que já tem os dados corretos. Se já existir backup na nuvem, você escolhe entre carregá-lo ou substituí-lo."
              >
                {isBusy ? <Loader2 size={15} className="spin" /> : <CloudUpload size={15} />}
                <span>Conectar e Salvar Dados Atuais</span>
              </button>

              <button
                type="button"
                className="btn btn-primary"
                disabled={isBusy}
                onClick={handleConnectLoad}
                title="Recomendado em outro computador: baixa o backup já salvo no GitHub sem sobrescrevê-lo"
              >
                <CloudDownload size={15} />
                <span>Carregar do GitHub</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
