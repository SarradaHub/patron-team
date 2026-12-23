import React, { useMemo } from 'react';
import QueueMoveButtons from './QueueMoveButtons.jsx';

const STATUS_CLASS = {
  available: 'status-available',
  in_field: 'status-in-field',
  tired: 'status-tired',
};

const BADGE_CLASS = {
  in_field: 'badge-positive',
  tired: 'badge-warning',
};

function PlayerRow({
  player,
  index,
  total,
  statusText,
  skill,
  onRemove,
  onFieldTired,
  onSubstitute,
  onRoster = false,
  onEditPlayer,
  onDeletePlayer,
  onMove,
}) {
  const waiting = statusText.startsWith('Próximo');
  const badgeClass = BADGE_CLASS[player.status] || (waiting ? 'badge-info' : 'badge-neutral');
  const benchActive = player.status !== 'in_field' && player.status !== 'tired';

  return (
    <li className={`player-item ${STATUS_CLASS[player.status] || ''}`}>
      <span className="player-position">#{index + 1}</span>
      <span className="player-main">
        <span className="player-name">{player.name || '—'}</span>
        {skill != null && (
          <span className="player-skill" title="Nível técnico: G + A + 3×V + E (global)">
            Nível {skill}
          </span>
        )}
      </span>
      <span className={`badge ${badgeClass} player-status`}>{statusText}</span>
      <QueueMoveButtons
        name={player.name}
        isFirst={index === 0}
        isLast={index === total - 1}
        onMove={onMove ? (direction) => onMove(player, direction) : null}
      />
      {player.status === 'in_field' && (
        <div className="player-actions">
          <button
            type="button"
            className="btn btn-queue-tired btn-queue-icon"
            onClick={() => onFieldTired?.(player)}
            title="Cansado — escolher quem entra"
            aria-label="Cansado — escolher quem entra"
          >
            Cansado
          </button>
          <button
            type="button"
            className="btn btn-queue-sub btn-queue-icon"
            onClick={() => onSubstitute?.(player)}
            title="Substituir — escolher jogador"
            aria-label="Substituir — escolher jogador"
          >
            Sub
          </button>
        </div>
      )}
      {benchActive && (
        <div className="player-actions player-actions-bench">
          <button
            type="button"
            className="btn btn-queue-tired btn-queue-icon"
            onClick={() => onRemove(player.id, 'tired', false)}
            title="Cansado — marcar como cansado (fora de campo)"
            aria-label="Cansado — marcar como cansado (fora de campo)"
          >
            Cansado
          </button>
          {onRoster && (
            <button
              type="button"
              className="btn btn-queue-sub btn-queue-icon"
              onClick={() => onSubstitute?.(player)}
              title="Substituir — escolher jogador"
              aria-label="Substituir — escolher jogador"
            >
              Sub
            </button>
          )}
        </div>
      )}
      {(onEditPlayer || onDeletePlayer) && (
        <div className="player-actions player-actions-edit">
          {onEditPlayer && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onEditPlayer(player)}
              aria-label={`Editar jogador ${player.name || ''}`.trim()}
            >
              Editar
            </button>
          )}
          {onDeletePlayer && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-danger-text"
              onClick={() => onDeletePlayer(player.id)}
              aria-label={`Excluir jogador ${player.name || ''}`.trim()}
            >
              Excluir
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Fila de linha em ordem de chegada (joinedAt): setas reordenam, Cansado/Sub agem no jogador.
 */
export default function QueueList({
  players,
  onRemove,
  onFieldTired,
  onSubstitute,
  rosterPlayerIds,
  onEditPlayer,
  onDeletePlayer,
  onMove,
  skillById = null,
  waitingTeams = [],
}) {
  const waitingNumberByPlayerId = useMemo(() => {
    const m = new Map();
    waitingTeams.forEach((team, idx) => {
      for (const pid of team.players || []) m.set(pid, idx + 1);
    });
    return m;
  }, [waitingTeams]);

  const statusText = (player) => {
    if (player.status === 'in_field') return 'Em campo';
    if (player.status === 'tired') return 'Cansado';
    const n = waitingNumberByPlayerId.get(player.id);
    return n != null ? `Próximo nº ${n}` : 'Disponível';
  };

  return (
    <div className="queue-list-block" data-testid="queue-panel">
      <h3 className="subpanel-title">Fila de linha ({players.length})</h3>
      {players.length === 0 ? (
        <p className="empty-message">Nenhum jogador na fila. Use a entrada rápida para adicionar.</p>
      ) : (
        <ul className="player-list">
          {players.map((player, index) => (
            <PlayerRow
              key={player.id}
              player={player}
              index={index}
              total={players.length}
              statusText={statusText(player)}
              skill={skillById ? skillById.get(String(player.id)) || 0 : null}
              onRemove={onRemove}
              onFieldTired={onFieldTired}
              onSubstitute={onSubstitute}
              onRoster={rosterPlayerIds?.has(player.id)}
              onEditPlayer={onEditPlayer}
              onDeletePlayer={onDeletePlayer}
              onMove={onMove}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
