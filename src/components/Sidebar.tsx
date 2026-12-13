import {
  BookOpen,
  CalendarDays,
  GraduationCap,
  Settings,
  Users,
  X,
} from 'lucide-react';
import type { ActiveTab, ScheduleEvaluation, TimetableData } from '../types/timetable';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  data: TimetableData;
  evaluation: ScheduleEvaluation;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  data,
  evaluation,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: { id: ActiveTab; label: string; icon: typeof CalendarDays; count?: number; section: 'main' | 'manage' }[] = [
    { id: 'grade', label: 'Grade Horária', icon: CalendarDays, section: 'main' },
    { id: 'turmas', label: 'Turmas & Matriz', icon: GraduationCap, count: data.classes.length, section: 'manage' },
    { id: 'professores', label: 'Professores', icon: Users, count: data.teachers.length, section: 'manage' },
    { id: 'disciplinas', label: 'Disciplinas', icon: BookOpen, count: data.subjects.length, section: 'manage' },
    { id: 'config', label: 'Regras & Escola', icon: Settings, section: 'manage' },
  ];

  const handleNav = (tab: ActiveTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && <div className="sidebar-scrim no-print" onClick={onCloseMobile} />}
      <aside className={`sidebar no-print ${mobileOpen ? 'open' : ''}`} aria-label="Navegação principal">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <CalendarDays size={18} strokeWidth={2.2} />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="brand-title">Horário Escolar</div>
            <div className="brand-sub">Fund. II &amp; Ensino Médio</div>
          </div>
          {mobileOpen && (
            <button
              type="button"
              className="btn btn-icon"
              onClick={onCloseMobile}
              aria-label="Fechar menu"
              style={{ border: 'none', background: 'transparent' }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Planejamento</div>
          {navItems
            .filter((i) => i.section === 'main')
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => handleNav(item.id)}
                >
                  <span className="nav-item-left">
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </span>
                </button>
              );
            })}

          <div className="nav-section-label" style={{ marginTop: 8 }}>
            Cadastros &amp; Regras
          </div>
          {navItems
            .filter((i) => i.section === 'manage')
            .map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => handleNav(item.id)}
                >
                  <span className="nav-item-left">
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && <span className="nav-badge">{item.count}</span>}
                </button>
              );
            })}
        </nav>

        <div className="sidebar-footer">
          <div className="school-summary-card">
            <div className="school-summary-name">{data.school.name || 'Minha Escola'}</div>
            <div className="school-summary-meta tabular">
              <span>{evaluation.totalLessonsPlaced}/{evaluation.totalLessonsExpected} aulas</span>
              <span
                style={{
                  color:
                    evaluation.hardConflicts.length === 0 && evaluation.totalTeacherGaps === 0
                      ? 'var(--success)'
                      : 'var(--warning)',
                  fontWeight: 600,
                }}
              >
                {evaluation.qualityScore}% qualid.
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${evaluation.qualityScore}%`,
                  background:
                    evaluation.qualityScore >= 85
                      ? 'var(--success)'
                      : evaluation.qualityScore >= 65
                        ? 'var(--warning)'
                        : 'var(--danger)',
                }}
              />
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
