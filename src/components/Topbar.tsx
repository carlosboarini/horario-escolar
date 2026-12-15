import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  CloudOff,
  CloudUpload,
  Download,
  FileJson,
  FileSpreadsheet,
  Loader2,
  Menu,
  Moon,
  Printer,
  Save,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import type { ActiveTab, PrintMode } from '../types/timetable';
import { formatSyncTimestamp, type GitHubSyncConfig } from '../utils/githubSync';
import type { GitHubSyncState } from './GitHubSyncModal';

interface TopbarProps {
  activeTab: ActiveTab;
  schoolName: string;
  theme: 'light' | 'dark';
  isGenerating: boolean;
  saveStatus: { ok: boolean; time: string };
  githubConfig: GitHubSyncConfig;
  githubSyncState: GitHubSyncState;
  onOpenGitHubSync: () => void;
  onQuickSaveGitHub: () => void;
  onToggleTheme: () => void;
  onGenerate: () => void;
  onOpenMobileMenu: () => void;
  onPrint: (mode: PrintMode) => void;
  onExportClassesCSV: () => void;
  onExportTeachersCSV: () => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  grade: 'Grade Horária',
  turmas: 'Turmas e Matriz Curricular',
  professores: 'Professores e Disponibilidade',
  disciplinas: 'Disciplinas',
  config: 'Configurações e Regras da Escola',
};

export function Topbar({
  activeTab,
  schoolName,
  theme,
  isGenerating,
  saveStatus,
  githubConfig,
  githubSyncState,
  onOpenGitHubSync,
  onQuickSaveGitHub,
  onToggleTheme,
  onGenerate,
  onOpenMobileMenu,
  onPrint,
  onExportClassesCSV,
  onExportTeachersCSV,
  onExportJSON,
  onImportJSON,
}: TopbarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isGitHubConnected = Boolean(githubConfig.token.trim());
  const isGitHubSyncing = githubSyncState.status === 'syncing';
  const isGitHubError = githubSyncState.status === 'error';
  const lastGitHubTime = formatSyncTimestamp(githubConfig.lastSyncedAt);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleGitHubButtonClick = () => {
    if (!isGitHubConnected || isGitHubError || !githubSyncState.dirty) {
      onOpenGitHubSync();
    } else {
      onQuickSaveGitHub();
    }
  };

  return (
    <header className="topbar no-print">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-icon mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Abrir navegação"
        >
          <Menu size={18} />
        </button>
        <h1 className="page-heading">{TAB_TITLES[activeTab]}</h1>
        <span className="pill pill-neutral" style={{ display: 'inline-flex' }}>
          {schoolName || 'Minha Escola'}
        </span>
        <span
          className={`pill tabular ${saveStatus.ok ? 'pill-success' : 'pill-danger'}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}
          title={
            saveStatus.ok
              ? 'Alterações salvas automaticamente neste navegador. Use "Salvar no GitHub" para guardar na nuvem privada ou "Backup" para arquivo (.json).'
              : 'O navegador bloqueou o salvamento local (ex.: aba anônima ou armazenamento cheio). Use "Salvar no GitHub" ou "Backup".'
          }
        >
          {saveStatus.ok ? <Check size={12} /> : <AlertTriangle size={12} />}
          <span>{saveStatus.ok ? `Salvo ${saveStatus.time}` : 'Erro ao salvar'}</span>
        </span>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          aria-label={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
        >
          {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        <button
          type="button"
          className="btn"
          disabled={isGitHubSyncing}
          onClick={handleGitHubButtonClick}
          style={
            isGitHubError
              ? { borderColor: 'var(--danger)', color: 'var(--danger)' }
              : isGitHubConnected && !githubSyncState.dirty
                ? { borderColor: 'var(--success)', color: 'var(--success)' }
                : undefined
          }
          title={
            !isGitHubConnected
              ? 'Conectar ao GitHub para salvar os dados atuais e futuras edições em um Gist privado na nuvem'
              : isGitHubError
                ? `Erro ao sincronizar com GitHub: ${githubSyncState.errorMessage || 'clique para ver detalhes'}`
                : githubSyncState.dirty
                  ? 'Clique para enviar as alterações recentes para o seu Gist privado no GitHub'
                  : `Sincronizado com GitHub Gist privado${lastGitHubTime ? ` (${lastGitHubTime})` : ''}. Clique para gerenciar ou carregar de outro computador.`
          }
        >
          {isGitHubSyncing ? (
            <>
              <Loader2 size={15} className="spin" />
              <span>Salvando...</span>
            </>
          ) : isGitHubError ? (
            <>
              <CloudOff size={15} />
              <span>Erro GitHub</span>
            </>
          ) : isGitHubConnected && !githubSyncState.dirty ? (
            <>
              <Cloud size={15} />
              <span className="tabular">{lastGitHubTime ? `GitHub ${lastGitHubTime}` : 'GitHub OK'}</span>
            </>
          ) : (
            <>
              <CloudUpload size={15} />
              <span>Salvar no GitHub</span>
            </>
          )}
        </button>

        <button
          type="button"
          className="btn"
          onClick={onExportJSON}
          title="Baixar arquivo de backup (.json) com todos os professores, disponibilidades, turmas e grade"
        >
          <Save size={15} />
          <span>Backup</span>
        </button>

        <div className="dropdown-wrap" ref={dropRef}>
          <button
            type="button"
            className="btn"
            onClick={() => setExportOpen((o) => !o)}
            aria-expanded={exportOpen}
          >
            <Download size={15} />
            <span>Exportar</span>
          </button>

          {exportOpen && (
            <div className="dropdown-menu" role="menu">
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onPrint('current');
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Printer size={14} /> Imprimir visão atual
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>PDF</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onPrint('all-classes');
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Printer size={14} /> Imprimir todas as turmas
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>PDF</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onPrint('all-teachers');
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Printer size={14} /> Imprimir todos os professores
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>PDF</span>
              </button>

              <div className="dropdown-sep" />

              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportClassesCSV();
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileSpreadsheet size={14} /> Excel / CSV (Turmas)
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>.csv</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportTeachersCSV();
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileSpreadsheet size={14} /> Excel / CSV (Professores)
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>.csv</span>
              </button>

              <div className="dropdown-sep" />

              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  onExportJSON();
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileJson size={14} /> Salvar backup completo
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>.json</span>
              </button>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  setExportOpen(false);
                  fileRef.current?.click();
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Upload size={14} /> Carregar backup (.json)
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>Abrir</span>
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportJSON(file);
              e.target.value = '';
            }}
          />
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onGenerate}
          disabled={isGenerating}
        >
          {isGenerating ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
          <span>{isGenerating ? 'Buscando...' : 'Gerar Horário'}</span>
        </button>
      </div>
    </header>
  );
}
