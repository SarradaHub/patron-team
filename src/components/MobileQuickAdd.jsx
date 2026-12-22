import React, { useRef, useState } from 'react';
import PlayerNameSelect from './PlayerNameSelect.jsx';
import { usePlayerPicker } from './usePlayerPicker.js';

/**
 * Barra fixa de entrada rápida (só abaixo de 1024px): mesmo `onAddPlayer` do formulário de Controles.
 */
export default function MobileQuickAdd({
  onAddPlayer,
  onAddExistingPlayer = () => {},
  players = [],
  loadRemotePlayers = null,
  disabled = false,
}) {
  const [goalkeeperOnly, setGoalkeeperOnly] = useState(false);
  const inputRef = useRef(null);
  const picker = usePlayerPicker({
    onAddPlayer,
    onAddExistingPlayer,
    onAdded: () => {
      setGoalkeeperOnly(false);
      inputRef.current?.focus();
    },
  });

  const handleSubmit = async (event) => {
    event.preventDefault();
    inputRef.current?.focus();
    if (disabled) return;
    await picker.submit({ goalkeeperOnly });
  };

  return (
    <form
      className="mobile-quick-add"
      data-testid="mobile-quick-add"
      aria-label="Adicionar jogador rápido"
      onSubmit={handleSubmit}
    >
      <label className="visually-hidden" htmlFor="mobile-add-input">
        Nome do jogador
      </label>
      <PlayerNameSelect
        ref={inputRef}
        inputId="mobile-add-input"
        testId="mobile-add-input"
        players={players}
        loadRemotePlayers={loadRemotePlayers}
        onSelectPlayer={picker.addExisting}
        onCreatePlayer={(name) => picker.addNew(name, { goalkeeperOnly })}
        inputValue={picker.inputValue}
        onInputChange={picker.type}
        menuPlacement="top"
      />
      <button
        type="button"
        className={`btn mobile-gk-toggle${goalkeeperOnly ? ' is-pressed' : ''}`}
        aria-pressed={goalkeeperOnly}
        title="Só goleiro"
        onClick={() => setGoalkeeperOnly((value) => !value)}
        data-testid="mobile-gk-toggle"
      >
        Gol
      </button>
      <button
        type="submit"
        className="btn btn-primary"
        disabled={disabled}
        data-testid="mobile-add-submit"
      >
        Adicionar
      </button>
    </form>
  );
}
