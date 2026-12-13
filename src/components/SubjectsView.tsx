import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { DoubleMode, Subject, TimetableData } from '../types/timetable';

interface SubjectsViewProps {
  data: TimetableData;
  onAddSubject: (initial?: { name?: string; code?: string }) => void;
  onUpdateSubject: (subjectId: string, updater: (s: Subject) => Subject) => void;
  onDeleteSubject: (subjectId: string) => void;
}

export function SubjectsView({
  data,
  onAddSubject,
  onUpdateSubject,
  onDeleteSubject,
}: SubjectsViewProps) {
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      onAddSubject();
      return;
    }
    onAddSubject({ name: newName.trim(), code: newCode.trim() });
    setNewName('');
    setNewCode('');
  };

  return (
    <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="toolbar-row">
        <div>
          <strong style={{ fontSize: 15 }}>Disciplinas Cadastradas ({data.subjects.length})</strong>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Clique em qualquer nome abaixo para editar diretamente ou cadastre novas disciplinas no formulário rápido.
          </div>
        </div>
      </div>

      {/* Quick-add new subject form */}
      <form
        onSubmit={handleQuickAdd}
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(200px, 1fr) 120px auto',
          gap: 10,
          alignItems: 'end',
          padding: '12px 14px',
          borderRadius: 10,
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <label className="field-label">
          Acrescentar nova disciplina
          <input
            type="text"
            className="input"
            placeholder="Ex.: Projeto de Vida, Robótica, Espanhol..."
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </label>
        <label className="field-label">
          Sigla (opcional)
          <input
            type="text"
            className="input mono"
            maxLength={6}
            placeholder="Ex.: PROJ"
            value={newCode}
            style={{ textTransform: 'uppercase' }}
            onChange={(e) => setNewCode(e.target.value.toUpperCase().slice(0, 6))}
          />
        </label>
        <button type="submit" className="btn btn-primary" style={{ height: 36 }}>
          <Plus size={15} /> Adicionar
        </button>
      </form>

      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 58 }}>Cor</th>
              <th>Nome da Disciplina (editável)</th>
              <th style={{ width: 96 }}>Sigla</th>
              <th style={{ width: 88 }}>Máx/dia</th>
              <th style={{ width: 160 }}>Geminadas padrão</th>
              <th style={{ width: 40 }} />
            </tr>
          </thead>
          <tbody>
            {data.subjects.map((subj) => (
              <tr key={subj.id}>
                <td>
                  <input
                    type="color"
                    value={subj.color}
                    aria-label={`Cor de ${subj.name}`}
                    onChange={(e) =>
                      onUpdateSubject(subj.id, (s) => ({ ...s, color: e.target.value }))
                    }
                    style={{
                      width: 34,
                      height: 30,
                      padding: 2,
                      borderRadius: 6,
                      border: '1px solid var(--border-subtle)',
                      background: 'transparent',
                      cursor: 'pointer',
                    }}
                  />
                </td>
                <td style={{ minWidth: 190 }}>
                  <input
                    type="text"
                    className="input"
                    value={subj.name}
                    onChange={(e) =>
                      onUpdateSubject(subj.id, (s) => ({ ...s, name: e.target.value }))
                    }
                  />
                </td>
                <td>
                  <input
                    type="text"
                    className="input mono"
                    maxLength={6}
                    value={subj.code}
                    style={{ textTransform: 'uppercase', fontWeight: 600 }}
                    onChange={(e) =>
                      onUpdateSubject(subj.id, (s) => ({
                        ...s,
                        code: e.target.value.toUpperCase().slice(0, 6),
                      }))
                    }
                  />
                </td>
                <td>
                  <input
                    type="number"
                    className="input tabular"
                    min={1}
                    max={5}
                    value={subj.defaultMaxPerDay}
                    onChange={(e) =>
                      onUpdateSubject(subj.id, (s) => ({
                        ...s,
                        defaultMaxPerDay: Math.max(1, Number(e.target.value) || 2),
                      }))
                    }
                  />
                </td>
                <td>
                  <select
                    className="select"
                    value={subj.defaultDouble}
                    onChange={(e) =>
                      onUpdateSubject(subj.id, (s) => ({
                        ...s,
                        defaultDouble: e.target.value as DoubleMode,
                      }))
                    }
                  >
                    <option value="prefer">Preferir duplas</option>
                    <option value="neutral">Indiferente</option>
                    <option value="avoid">Evitar duplas</option>
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn btn-icon btn-danger-ghost"
                    style={{ width: 32, height: 32 }}
                    title="Excluir disciplina"
                    onClick={() => onDeleteSubject(subj.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
