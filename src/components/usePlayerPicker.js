import { useState } from 'react';

/**
 * Estado do campo de jogador. Escolher uma opção (jogador existente ou "Cadastrar") já adiciona;
 * o botão envia o texto digitado. As ações devolvem 'empty', 'added' ou 'rejected'.
 * O campo limpa na hora do envio para aceitar o próximo nome enquanto o anterior ainda grava;
 * se o cadastro for recusado, o texto volta, a menos que já tenham digitado outro.
 */
export function usePlayerPicker({ onAddPlayer, onAddExistingPlayer, onAdded = () => {}, onType = () => {} }) {
  const [inputValue, setInputValue] = useState('');

  const run = async (action, text = '') => {
    setInputValue('');
    const ok = await action();
    if (ok === false) {
      setInputValue((current) => current || text);
      return 'rejected';
    }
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
    return run(() => onAddPlayer(trimmed, options), name);
  };

  const addExisting = (player) => run(() => onAddExistingPlayer(player));

  return {
    inputValue,
    type,
    addNew,
    addExisting,
    submit: (options) => addNew(inputValue, options),
  };
}
