import React from 'react';

/**
 * Setas ↑/↓ para trocar a posição do jogador com o vizinho da lista.
 */
export default function QueueMoveButtons({ name, isFirst, isLast, onMove }) {
  if (!onMove) return null;
  const label = name || 'jogador';
  return (
    <div className="queue-move" role="group" aria-label={`Mover ${label} na fila`}>
      <button
        type="button"
        className="btn btn-icon queue-move-btn"
        disabled={isFirst}
        onClick={() => onMove('up')}
        aria-label={`Subir ${label} na fila`}
        title="Subir na fila"
      >
        <span aria-hidden="true">↑</span>
      </button>
      <button
        type="button"
        className="btn btn-icon queue-move-btn"
        disabled={isLast}
        onClick={() => onMove('down')}
        aria-label={`Descer ${label} na fila`}
        title="Descer na fila"
      >
        <span aria-hidden="true">↓</span>
      </button>
    </div>
  );
}
