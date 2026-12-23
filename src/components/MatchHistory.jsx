import React, { useState } from 'react';
import { labelMatchSide, matchSideName } from '../domain/teamLabels.js';
import {
  externalGoalkeeperOptionIds,
  matchRosterIds,
} from '../domain/goalkeeperEligibility.js';
import QuickGoalBoard from './QuickGoalBoard.jsx';

const RESULT_CLASS = {
  A_win: 'result-a-win',
  B_win: 'result-b-win',
  draw: 'result-draw',
};

function ResultButtons({ match, nameA, nameB, current = null, onPick, testIdPrefix }) {
  const buttons = [
    { result: 'A_win', label: `${nameA} venceu`, className: 'btn-a-win' },
    { result: 'B_win', label: `${nameB} venceu`, className: 'btn-b-win' },
    { result: 'draw', label: 'Empate', className: 'btn-draw' },
  ];
  return (
    <div className="match-line-finalize" role="group" aria-label="Resultado">
      {buttons.map(({ result, label, className }) => (
        <button
          key={result}
          type="button"
          className={`btn btn-match btn-match-outcome ${className}${
            current === result ? ' is-current' : ''
          }`}
          aria-pressed={current ? current === result : undefined}
          data-testid={testIdPrefix ? `${testIdPrefix}-${result}` : undefined}
          onClick={() => onPick(match, result)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function MatchCard({
  match,
  teams,
  teamMap,
  teamLabelById,
  matchScores,
  players,
  playerById,
  onEditStats,
  onEditScheduledMatch,
  onDeleteMatch,
  onFinalizeResult,
  onCorrectResult,
  onQuickGoal,
  onRemoveQuickGoal,
  onUpdateQuickGoal,
}) {
  const [editing, setEditing] = useState(false);
  const isScheduled = match.status === 'scheduled';
  const isFinalized = match.status === 'finalized';
  const playerName = (id) => playerById[id]?.name || 'Jogador';

  const nameA = matchSideName(match, 'A', teamMap, teamLabelById);
  const nameB = matchSideName(match, 'B', teamMap, teamLabelById);
  const sideLabelA = labelMatchSide(match.teamA, 'A', teamMap, match, teamLabelById);
  const sideLabelB = labelMatchSide(match.teamB, 'B', teamMap, match, teamLabelById);

  const outcomeText = () => {
    if (!match.result) return '';
    if (match.result === 'draw') {
      if (!match.drawStayTeamId) return 'Empate';
      return `Empate · ficou: ${match.drawStayTeamId === match.teamA ? nameA : nameB}`;
    }
    return `${match.result === 'A_win' ? nameA : nameB} venceu`;
  };

  const quickGoalSides = () => {
    const s = matchScores?.[match.id];
    const events = match.events || [];
    const { idsA, idsB } = matchRosterIds(match, teamMap[match.teamA], teamMap[match.teamB]);
    const goalkeepersFor = (teamId, own, other) => {
      if (own) return [own];
      return externalGoalkeeperOptionIds(match, teams, players, teamId, idsA, idsB)
        .filter((id) => playerById[id]?.goalkeeperOnly && id !== other)
        .sort((x, y) => playerName(x).localeCompare(playerName(y), 'pt-BR'));
    };
    return [
      {
        key: 'a',
        teamId: match.teamA,
        roster: idsA,
        score: s?.scoreA ?? 0,
        letter: 'A',
        goalkeepers: goalkeepersFor(match.teamA, s?.goalkeeperA, s?.goalkeeperB),
      },
      {
        key: 'b',
        teamId: match.teamB,
        roster: idsB,
        score: s?.scoreB ?? 0,
        letter: 'B',
        goalkeepers: goalkeepersFor(match.teamB, s?.goalkeeperB, s?.goalkeeperA),
      },
    ].map((side) => ({
      ...side,
      name: side.letter === 'A' ? nameA : nameB,
      events: events.filter((e) => e.teamId === side.teamId),
    }));
  };

  const scoreLine = () => {
    const s = matchScores?.[match.id];
    return s ? `${s.scoreA} × ${s.scoreB}` : '— × —';
  };

  const showBoard = Boolean(onQuickGoal) && (isScheduled || (isFinalized && editing));
  const goalHandlers = {
    onAddGoal: (teamId, scorerId, assistId) => onQuickGoal(match, { teamId, scorerId, assistId }),
    onRemoveGoal: (event) => onRemoveQuickGoal?.(match, event),
    onUpdateGoal: onUpdateQuickGoal
      ? (event, scorerId, assistId) => onUpdateQuickGoal(match, event, { scorerId, assistId })
      : undefined,
  };

  return (
    <li
      className={`match-item ${isScheduled ? 'match-scheduled' : RESULT_CLASS[match.result] || ''}`}
      data-testid={`match-item-${match.id}`}
    >
      <div className="match-card-stack">
        <div className="match-line-teams match-line-teams--standard-ab">
          <span className="match-line-team-slot match-line-team-slot--a">{sideLabelA}</span>
          <span className="match-line-vs" aria-hidden="true">
            ×
          </span>
          <span className="match-line-team-slot match-line-team-slot--b">{sideLabelB}</span>
          {isScheduled && <span className="badge badge-scheduled">Agendada</span>}
          {isFinalized && match.result && (
            <span className="badge badge-neutral match-score-result">{outcomeText()}</span>
          )}
        </div>
        {showBoard ? (
          <QuickGoalBoard
            match={match}
            sides={quickGoalSides()}
            playerName={playerName}
            {...goalHandlers}
          />
        ) : (
          <div className="match-line-score">
            <span className="match-score-nums">{scoreLine()}</span>
          </div>
        )}
        <div className="match-line-time">{new Date(match.timestamp).toLocaleString('pt-BR')}</div>
        {isScheduled && onFinalizeResult && (
          <ResultButtons match={match} nameA={nameA} nameB={nameB} onPick={onFinalizeResult} />
        )}
        {isFinalized && editing && onCorrectResult && (
          <div className="match-correct-result">
            <p className="field-label">Corrigir resultado (não gira a fila)</p>
            <ResultButtons
              match={match}
              nameA={nameA}
              nameB={nameB}
              current={match.result}
              onPick={onCorrectResult}
              testIdPrefix={`correct-result-${match.id}`}
            />
          </div>
        )}
        <div className="match-line-stats">
          {onEditStats && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onEditStats(match)}
            >
              Stats
            </button>
          )}
          {isScheduled && onEditScheduledMatch && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onEditScheduledMatch(match)}
              aria-label={`Editar partida ${sideLabelA} × ${sideLabelB}`}
            >
              Editar
            </button>
          )}
          {isFinalized && onQuickGoal && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              aria-expanded={editing}
              data-testid={`edit-finalized-${match.id}`}
              onClick={() => setEditing((open) => !open)}
            >
              {editing ? 'Concluir edição' : 'Editar jogo'}
            </button>
          )}
          {onDeleteMatch && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-danger-text"
              onClick={() => onDeleteMatch(match.id, match.status)}
              aria-label={`Excluir partida ${sideLabelA} × ${sideLabelB}`}
            >
              Excluir
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Lista de partidas (agendadas ou finalizadas) com placar, gols e ações.
 * Finalizadas abrem "Editar jogo": eventos, autor/assistência e correção do resultado.
 */
export default function MatchHistory({
  matches,
  teams,
  teamLabelById = {},
  matchScores,
  players = [],
  testId = 'matches-panel',
  title = null,
  emptyMessage = 'Nenhuma partida nesta rodada.',
  bare = false,
  ...handlers
}) {
  const teamMap = Object.fromEntries(teams.map((t) => [t.id, t]));
  const playerById = Object.fromEntries(players.map((p) => [p.id, p]));
  const sortedMatches = [...matches].sort(
    (a, b) => new Date(b.timestamp) - new Date(a.timestamp)
  );

  const list =
    sortedMatches.length === 0 ? (
      <p className="empty-message">{emptyMessage}</p>
    ) : (
      <ul className="match-list">
        {sortedMatches.map((match) => (
          <MatchCard
            key={match.id}
            match={match}
            teams={teams}
            teamMap={teamMap}
            teamLabelById={teamLabelById}
            matchScores={matchScores}
            players={players}
            playerById={playerById}
            {...handlers}
          />
        ))}
      </ul>
    );

  if (bare) return <div data-testid={testId}>{list}</div>;
  return (
    <div className="panel history-panel" data-testid={testId}>
      <h2>{title || `Partidas da rodada (${matches.length})`}</h2>
      {list}
    </div>
  );
}
