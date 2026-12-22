import { useState } from 'react';

/**
 * Estado do campo de jogador. Escolher uma opção (jogador existente ou "Cadastrar") já adiciona;
 * o botão envia o texto digitado. As ações devolvem 'empty', 'added' ou 'rejected'.
 */
export function usePlayerPicker({ onAddPlayer, onAddExistingPlayer, onAdded = () => {}, onType = () => {} }) {
  const [inputValue, setInputValue] = useState('');

  const finish = (ok) => {
    if (ok === false) return 'rejected';
    setInputValue('');
    onAdded();
    return 'added';
  };

  const type = (value) => {
    setInputValue(value);
    onType();
  };

  const addNew = async (name, options) => {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return 'empty';
    return finish(await onAddPlayer(trimmed, options));
  };

  const addExisting = async (player) => finish(await onAddExistingPlayer(player));

  return {
    inputValue,
    type,
    addNew,
    addExisting,
    submit: (options) => addNew(inputValue, options),
  };
}
