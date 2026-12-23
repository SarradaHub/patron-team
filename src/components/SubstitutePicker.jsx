import React from 'react';
import ModalFrame from './ModalFrame.jsx';

/**
 * Escolha de quem entra. `candidates` chega na ordem da fila; `queuePositionById` mostra o nº.
 */
export default function SubstitutePicker({
  title,
  message,
  candidates,
  queuePositionById = {},
  onPick,
  onCancel,
}) {
  return (
    <ModalFrame onClose={onCancel} labelledBy="substitute-picker-title">
      <div className="modal-content" onClick={(event) => event.stopPropagation()}>
        <h3 id="substitute-picker-title">{title}</h3>
        <p className="modal-sub">{message}</p>
        {candidates.length === 0 ? (
          <p className="empty-message">Nenhum jogador disponível.</p>
        ) : (
          <ol className="substitute-picker-list" data-testid="substitute-picker-list">
            {candidates.map((player) => (
              <li key={player.id}>
                <button
                  type="button"
                  className="btn btn-outline substitute-picker-option"
                  onClick={() => onPick(player)}
                >
                  {queuePositionById[player.id] != null && (
                    <span className="substitute-picker-pos">#{queuePositionById[player.id]}</span>
                  )}
                  <span>{player.name}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCancel}>
            Cancelar
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
