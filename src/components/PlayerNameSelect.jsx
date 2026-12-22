import React, { forwardRef, useCallback, useRef } from 'react';
import { components } from 'react-select';
import AsyncCreatableSelect from 'react-select/async-creatable';
import { filterRosterOptions, normalizePlayerName, rosterOptions } from '../domain/playerSearch.js';

const MAX_OPTIONS = 8;

function formatOptionLabel(option, { context }) {
  if (option.__isNew__ || context === 'value' || option.source !== 'cloud') return option.label;
  return (
    <span className="player-option">
      {option.label}
      <span className="player-option-tag">nuvem</span>
    </span>
  );
}

/**
 * Campo de nome com busca no elenco do aparelho e, com login, no banco. Só oferece
 * "Cadastrar" quando nenhum jogador tem o mesmo nome.
 */
const PlayerNameSelect = forwardRef(function PlayerNameSelect(
  {
    inputId,
    testId,
    players = [],
    loadRemotePlayers = null,
    onSelectPlayer,
    onCreatePlayer,
    inputValue,
    onInputChange,
    disabled = false,
    placeholder = 'Nome do jogador...',
    autoFocus = false,
    invalid = false,
    describedBy,
    className = '',
    menuPlacement = 'auto',
  },
  ref
) {
  const remoteRef = useRef(null);

  const Input = useCallback(
    (props) => <components.Input {...props} data-testid={testId} enterKeyHint="done" />,
    [testId]
  );

  const remotePlayers = async () => {
    if (!loadRemotePlayers) return [];
    remoteRef.current ??= loadRemotePlayers().catch(() => []);
    return remoteRef.current;
  };

  const loadOptions = async (query) => {
    const options = rosterOptions(players, await remotePlayers());
    return filterRosterOptions(options, query).slice(0, MAX_OPTIONS);
  };

  const isValidNewOption = (query, _selected, options) => {
    const target = normalizePlayerName(query);
    return Boolean(target) && !options.some((option) => normalizePlayerName(option.label) === target);
  };

  return (
    <AsyncCreatableSelect
      ref={ref}
      inputId={inputId}
      className={`player-select ${className}`.trim()}
      classNamePrefix="player-select"
      unstyled
      components={{ Input, DropdownIndicator: null, IndicatorSeparator: null }}
      cacheOptions={false}
      defaultOptions={false}
      loadOptions={loadOptions}
      isValidNewOption={isValidNewOption}
      formatCreateLabel={(query) => `Cadastrar "${query.trim()}"`}
      formatOptionLabel={formatOptionLabel}
      noOptionsMessage={({ inputValue: query }) => (query.trim() ? 'Nenhum jogador encontrado' : null)}
      loadingMessage={() => 'Buscando jogadores…'}
      value={null}
      onChange={(option) => option && onSelectPlayer(option.player)}
      onCreateOption={onCreatePlayer}
      inputValue={inputValue}
      onInputChange={(next, { action }) => {
        if (action === 'input-change') onInputChange(next);
      }}
      onMenuOpen={() => {
        remoteRef.current = null;
      }}
      isDisabled={disabled}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-invalid={invalid ? 'true' : undefined}
      aria-describedby={describedBy}
      openMenuOnClick={false}
      menuPlacement={menuPlacement}
    />
  );
});

export default PlayerNameSelect;
