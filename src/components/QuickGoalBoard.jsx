import React, { useState } from 'react';

function PlayerOptions({ side, playerName, exclude }) {
  const field = side.roster.filter((id) => id !== exclude);
  const goalkeepers = (side.goalkeepers || []).filter((id) => id !== exclude);
  const option = (id) => (
    <option key={id} value={id}>
      {playerName(id)}
    </option>
  );
  if (goalkeepers.length === 0) return field.map(option);
  return (
    <>
      <optgroup label="Linha">{field.map(option)}</optgroup>
      <optgroup label="Goleiros">{goalkeepers.map(option)}</optgroup>
    </>
  );
}

function QuickGoalSide({ matchId, side, playerName, onAddGoal, onRemoveGoal, onUpdateGoal }) {
  const [scorerId, setScorerId] = useState('');
  const [assistId, setAssistId] = useState('');
  const [editingEvent, setEditingEvent] = useState(null);
  const scorerSelectId = `quick-scorer-${matchId}-${side.key}`;
  const assistSelectId = `quick-assist-${matchId}-${side.key}`;

  const reset = () => {
    setScorerId('');
    setAssistId('');
    setEditingEvent(null);
  };

  const handleSubmit = async () => {
    const saved = editingEvent
      ? await onUpdateGoal(editingEvent, scorerId || null, assistId || null)
      : await onAddGoal(side.teamId, scorerId || null, assistId || null);
    if (saved) reset();
  };

  const startEdit = (event) => {
    setEditingEvent(event);
    setScorerId(String(event.scorerId));
    setAssistId(event.assistId ? String(event.assistId) : '');
  };

  return (
    <div className={`team-score-box team-score-box--${side.key}`} data-testid={`quick-goal-${side.key}`}>
      <div className="team-score-head">
        <span className="team-score-name">{side.name}</span>
        <span className="score-num" aria-label={`${side.name}: ${side.score} gols`}>
          {side.score}
        </span>
      </div>
      <label className="quick-goal-field" htmlFor={scorerSelectId}>
        Gol
        <select
          id={scorerSelectId}
          className="input-text quick-goal-select"
          value={scorerId}
          onChange={(e) => setScorerId(e.target.value)}
        >
          <option value="">Quem marcou?</option>
          <PlayerOptions side={side} playerName={playerName} />
        </select>
      </label>
      <label className="quick-goal-field" htmlFor={assistSelectId}>
        Assistência
        <select
          id={assistSelectId}
          className="input-text quick-goal-select"
          value={assistId}
          onChange={(e) => setAssistId(e.target.value)}
        >
          <option value="">Sem assist.</option>
          <PlayerOptions side={side} playerName={playerName} exclude={scorerId} />
        </select>
      </label>
      <div className="quick-goal-actions">
        <button
          type="button"
          className={`btn btn-quick-goal btn-quick-goal--${side.key}`}
          onClick={handleSubmit}
          data-testid={`quick-goal-add-${side.key}`}
        >
          {editingEvent ? 'Salvar gol' : `+ Gol ${side.name}`}
        </button>
        {editingEvent && (
          <button type="button" className="btn btn-ghost" onClick={reset}>
            Cancelar
          </button>
        )}
      </div>
      {side.events.length > 0 && (
        <ul className="goal-event-list" aria-label={`Gols de ${side.name}`}>
          {side.events.map((event) => (
            <li
              key={event.id}
              className={`goal-event-item${editingEvent?.id === event.id ? ' is-editing' : ''}`}
            >
              <span className="goal-event-text">
                {playerName(event.scorerId)}
                {event.assistId && (
                  <span className="goal-event-assist"> (assist. {playerName(event.assistId)})</span>
                )}
              </span>
              {onUpdateGoal && (
                <button
                  type="button"
                  className="btn btn-ghost goal-event-edit"
                  aria-label={`Editar gol de ${playerName(event.scorerId)}`}
                  onClick={() => startEdit(event)}
                >
                  Editar
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost goal-event-remove"
                aria-label={`Remover gol de ${playerName(event.scorerId)}`}
                onClick={() => {
                  if (editingEvent?.id === event.id) reset();
                  onRemoveGoal(event);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Placar com gol rápido por lado (autor obrigatório, assistência opcional) e edição dos eventos.
 */
export default function QuickGoalBoard({
  match,
  sides,
  playerName,
  onAddGoal,
  onRemoveGoal,
  onUpdateGoal,
}) {
  return (
    <div className="scoreboard" data-testid="quick-goal-board">
      {sides.map((side) => (
        <QuickGoalSide
          key={side.key}
          matchId={match.id}
          side={side}
          playerName={playerName}
          onAddGoal={onAddGoal}
          onRemoveGoal={onRemoveGoal}
          onUpdateGoal={onUpdateGoal}
        />
      ))}
    </div>
  );
}
