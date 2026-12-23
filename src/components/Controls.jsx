import React, { useState, useRef } from 'react';
import PlayerNameSelect from './PlayerNameSelect.jsx';
import { usePlayerPicker } from './usePlayerPicker.js';

/**
 * Entrada rápida (área `quickadd` do grid): busca local/nuvem + Só goleiro + Adicionar.
 */
export default function Controls({
  onAddPlayer,
  onAddExistingPlayer = () => {},
  players = [],
  loadRemotePlayers = null,
  activeRoundId,
}) {
  const [nameError, setNameError] = useState('');
  const [addAsGoalkeeperOnly, setAddAsGoalkeeperOnly] = useState(false);
  const playerNameInputRef = useRef(null);
  const picker = usePlayerPicker({
    onAddPlayer,
    onAddExistingPlayer,
    onType: () => setNameError(''),
    onAdded: () => {
      setNameError('');
      setAddAsGoalkeeperOnly(false);
      playerNameInputRef.current?.focus();
    },
  });

  const handleAddPlayer = async (e) => {
    e.preventDefault();
    const result = await picker.submit({ goalkeeperOnly: addAsGoalkeeperOnly });
    if (result === 'empty') setNameError('Informe o nome do jogador.');
    playerNameInputRef.current?.focus();
  };

  const canAct = Boolean(activeRoundId);

  return (
    <section
      className="panel area-quickadd controls-panel"
      data-testid="controls-panel"
      aria-labelledby="quickadd-heading"
    >
      <div className="panel-header">
        <div className="panel-title-group">
          <span className="panel-kicker">Busca local e catálogo da nuvem</span>
          <h2 id="quickadd-heading" className="panel-title">
            Entrada rápida de jogador
          </h2>
        </div>
      </div>
      {!canAct && <p className="info-message">Carregando rodada…</p>}

      <div className="control-section controls-add-section">
        <label className="field-label" htmlFor="add-player-name">
          Nome
        </label>
        <form onSubmit={handleAddPlayer} className="add-player-form">
          <PlayerNameSelect
            ref={playerNameInputRef}
            inputId="add-player-name"
            testId="add-player-input"
            players={players}
            loadRemotePlayers={loadRemotePlayers}
            onSelectPlayer={picker.addExisting}
            onCreatePlayer={(name) => picker.addNew(name, { goalkeeperOnly: addAsGoalkeeperOnly })}
            inputValue={picker.inputValue}
            onInputChange={picker.type}
            autoFocus
            invalid={Boolean(nameError)}
            describedBy={nameError ? 'add-player-error' : undefined}
          />
          <button
            type="submit"
            className="btn btn-primary btn-add-player"
            disabled={!canAct}
            data-testid="add-player-submit"
          >
            Adicionar
          </button>
        </form>
        {nameError && (
          <p id="add-player-error" className="field-error" role="alert">
            {nameError}
          </p>
        )}
        <label className="modal-form-label modal-checkbox-row" htmlFor="add-player-gk-only">
          <input
            id="add-player-gk-only"
            type="checkbox"
            checked={addAsGoalkeeperOnly}
            onChange={(e) => setAddAsGoalkeeperOnly(e.target.checked)}
            disabled={!canAct}
          />
          Só goleiro (não entra na fila de linha nem na formação automática)
        </label>
      </div>
    </section>
  );
}
