import React from 'react';
import MatchHistory from './MatchHistory.jsx';

/**
 * Partida atual (área `match`): a agendada com placar, gol rápido e resultado.
 * Sem partida: frase + atalhos outline para Formar times e Agendar.
 */
export default function CurrentMatchCard({
  scheduledMatches,
  onFormTeam,
  onScheduleNext,
  canAct,
  canSchedule,
  ...historyProps
}) {
  const idle = scheduledMatches.length === 0;

  return (
    <section
      className={`panel area-match current-match-card${idle ? ' is-idle' : ''}`}
      aria-labelledby="current-match-heading"
    >
      <div className="panel-header">
        <div className="panel-title-group">
          <span className="panel-kicker">Placar, gols e resultado</span>
          <h2 id="current-match-heading" className="panel-title">
            Partida atual
          </h2>
        </div>
      </div>
      {idle ? (
        <div className="current-match-empty" data-testid="matches-panel">
          <p className="empty-message">
            Nenhuma partida agendada. Forme os times e agende a próxima partida.
          </p>
          <div className="current-match-empty-actions">
            <button type="button" className="btn btn-outline" disabled={!canAct} onClick={onFormTeam}>
              Formar times
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={!canAct || !canSchedule}
              onClick={onScheduleNext}
            >
              Agendar próxima partida
            </button>
          </div>
        </div>
      ) : (
        <MatchHistory bare matches={scheduledMatches} testId="matches-panel" {...historyProps} />
      )}
    </section>
  );
}
