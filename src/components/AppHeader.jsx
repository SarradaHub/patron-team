import React from 'react';
import RoundSelector from './RoundSelector.jsx';
import ThemeToggle from './ThemeToggle.jsx';

/**
 * Cabeçalho estrutural: título, fase automática, rodada, tema e o único Sair do app.
 */
export default function AppHeader({
  matchPhase = 'setup',
  rounds,
  activeRoundId,
  onSelectRound,
  onRenameRound,
  onSignOut = null,
}) {
  const live = matchPhase === 'live';
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand-block">
          <span className="brand-kicker">Gestão de pelada</span>
          <div className="brand-title-row">
            <h1 className="app-title">Fila de Times</h1>
            <span
              className={`phase-badge ${live ? 'phase-badge--live' : 'phase-badge--setup'}`}
              data-testid="match-phase-label"
              aria-live="polite"
            >
              {live ? 'Partida em curso' : 'Montagem'}
            </span>
          </div>
        </div>
        <RoundSelector
          rounds={rounds}
          activeRoundId={activeRoundId}
          onSelectRound={onSelectRound}
          onRenameRound={onRenameRound}
        />
        <div className="header-actions">
          <ThemeToggle className="btn-header" />
          {onSignOut && (
            <button
              type="button"
              className="btn-header"
              data-testid="sign-out-button"
              onClick={onSignOut}
            >
              Sair
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
