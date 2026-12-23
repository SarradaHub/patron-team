import React from 'react';
import { labelMatchSide } from '../domain/teamLabels.js';
import ModalFrame from './ModalFrame.jsx';

const COPY = {
  winner: {
    title: 'Empate: quem venceu?',
    text: 'A fila de espera não forma um time. Escolha o vencedor: ele fica em campo e o outro time vai para a fila.',
    pick: (side) => `${side} venceu`,
  },
  priority: {
    title: 'Desempate na fila',
    text: 'Há um time aguardando e o jogo empatou. Escolha qual lado entra com prioridade na fila.',
    pick: (side) => `Prioridade: ${side}`,
  },
};

/**
 * Empate que pede escolha: `winner` (fila de espera sem 1 time) ou `priority` (1 time aguardando).
 */
export default function DrawTiebreakerModal({
  match,
  mode = 'priority',
  teams,
  teamLabelById = {},
  onPick,
  onCancel,
}) {
  const teamMap = Object.fromEntries(teams.map((t) => [t.id, t]));
  const sideLineA = labelMatchSide(match.teamA, 'A', teamMap, match, teamLabelById);
  const sideLineB = labelMatchSide(match.teamB, 'B', teamMap, match, teamLabelById);
  const copy = COPY[mode] || COPY.priority;

  return (
    <ModalFrame onClose={onCancel}>
      <div className="modal-content match-stats-modal" data-testid="draw-tiebreaker-modal">
        <h3>{copy.title}</h3>
        <p className="modal-sub">{copy.text}</p>
        <div className="tiebreaker-actions">
          <div className="tiebreaker-picks-row">
            <button
              type="button"
              className="btn btn-match btn-a-win"
              onClick={() => onPick(match.teamA)}
            >
              {copy.pick(sideLineA)}
            </button>
            <button
              type="button"
              className="btn btn-match btn-b-win"
              onClick={() => onPick(match.teamB)}
            >
              {copy.pick(sideLineB)}
            </button>
          </div>
          <button type="button" className="btn btn-outline" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
