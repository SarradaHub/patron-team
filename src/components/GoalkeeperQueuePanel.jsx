import React from 'react';
import QueueMoveButtons from './QueueMoveButtons.jsx';
import { sortPlayersByQueueOrder } from '../domain/queueOrder.js';

function statusText(player) {
  if (player.status === 'in_field') return 'Em campo';
  if (player.status === 'tired') return 'Cansado';
  return 'Disponível';
}

const BADGE_CLASS = {
  in_field: 'badge-positive',
  tired: 'badge-warning',
};

export default function GoalkeeperQueuePanel({ players = [], onDeletePlayer, onMove }) {
  const goalkeeperPlayers = sortPlayersByQueueOrder(
    players.filter((p) => Boolean(p.preferGoalkeeper))
  );

  return (
    <div className="queue-list-block goalkeeper-panel" data-testid="goalkeeper-panel">
      <h3 className="subpanel-title">Goleiros ({goalkeeperPlayers.length})</h3>
      {goalkeeperPlayers.length === 0 ? (
        <p className="empty-message">Nenhum goleiro. Marque Só goleiro ao adicionar um jogador.</p>
      ) : (
        <ul className="player-list">
          {goalkeeperPlayers.map((player, index) => (
            <li key={player.id} className="player-item">
              <span className="player-position">#{index + 1}</span>
              <span className="player-main">
                <span className="player-name">{player.name || '—'}</span>
              </span>
              <span className={`badge ${BADGE_CLASS[player.status] || 'badge-neutral'} player-status`}>
                {statusText(player)}
              </span>
              <QueueMoveButtons
                name={player.name}
                isFirst={index === 0}
                isLast={index === goalkeeperPlayers.length - 1}
                onMove={
                  onMove
                    ? (direction) =>
                        onMove(player, direction, goalkeeperPlayers.map((p) => p.id))
                    : null
                }
              />
              {onDeletePlayer && (
                <div className="player-actions player-actions-edit">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger-text"
                    onClick={() => onDeletePlayer(player)}
                    title={
                      player.goalkeeperOnly
                        ? 'Excluir goleiro (remove do cadastro)'
                        : 'Remover da lista de goleiros (jogador continua na fila de linha)'
                    }
                    aria-label={
                      player.goalkeeperOnly
                        ? `Excluir goleiro ${player.name || ''}`.trim()
                        : `Remover ${player.name || ''} da lista de goleiros`.trim()
                    }
                  >
                    Excluir
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
