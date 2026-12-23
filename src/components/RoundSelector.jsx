import React, { useEffect, useState } from 'react';

/**
 * Campos da rodada no cabeçalho: nome editável, data de criação só leitura
 * e, com import legado de várias rodadas, o seletor da ativa.
 */
export default function RoundSelector({ rounds, activeRoundId, onSelectRound, onRenameRound }) {
  const active = rounds.find((r) => r.id === activeRoundId);
  const [draft, setDraft] = useState(active?.name ?? '');

  useEffect(() => {
    setDraft(active?.name ?? '');
  }, [active?.id, active?.name]);

  const commit = () => {
    if (!active || !onRenameRound) return;
    if (draft.trim() === (active.name || '').trim()) return;
    onRenameRound(active.id, draft);
  };

  if (!active) {
    return (
      <div className="round-meta-bar" data-testid="round-panel">
        <p className="header-loading">Carregando…</p>
      </div>
    );
  }

  return (
    <div className="round-meta-bar" data-testid="round-panel">
      {rounds.length > 1 && (
        <div className="header-field">
          <label className="header-field-label" htmlFor="roundSelect">
            Rodada ativa
          </label>
          <select
            id="roundSelect"
            data-testid="round-select"
            className="header-input"
            value={activeRoundId || ''}
            onChange={(e) => onSelectRound(e.target.value)}
          >
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({new Date(r.createdAt).toLocaleDateString('pt-BR')})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="header-field header-field-name">
        <label className="header-field-label" htmlFor="round-name">
          Nome da rodada
        </label>
        <input
          id="round-name"
          className="header-input header-input-name"
          data-testid="round-name-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      </div>
      {active.createdAt && (
        <div className="header-field">
          <span className="header-field-label" id="round-date-label">
            Data
          </span>
          <span className="header-static" aria-labelledby="round-date-label" data-testid="round-date">
            {new Date(active.createdAt).toLocaleDateString('pt-BR')}
          </span>
        </div>
      )}
    </div>
  );
}
