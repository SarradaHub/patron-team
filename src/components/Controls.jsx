import React, { useState, useRef } from 'react';
import { teamSizeFromInput } from '../domain/teamSize.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import PlayerNameSelect from './PlayerNameSelect.jsx';
import { usePlayerPicker } from './usePlayerPicker.js';

/**
 * Controles: jogadores, formar todos os times possíveis (limite N), agendar próxima partida, manutenção.
 */
export default function Controls({
  onAddPlayer,
  onAddExistingPlayer = () => {},
  players = [],
  loadRemotePlayers = null,
  onFormTeam,
  onScheduleNext,
  onRunMaintenance,
  activeRoundId,
  matchPhase = 'setup',
  formTeamsReady = false,
  hasScheduledMatch = false,
  teamSize,
  onTeamSizeChange,
}) {
  const [nameError, setNameError] = useState('');
  const [addAsGoalkeeperOnly, setAddAsGoalkeeperOnly] = useState(false);
  const playerNameInputRef = useRef(null);
  const [showMaintenanceConfirm, setShowMaintenanceConfirm] = useState(false);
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
    <div className="panel area-controls controls-panel" data-testid="controls-panel">
      <div className="panel-heading">
        <h2>Controles</h2>
        <span className="panel-heading-status" data-testid="match-phase-label">
          {matchPhase === 'live' ? 'Partida em curso' : 'Montagem'}
        </span>
      </div>
      {!canAct && <p className="info-message">Carregando rodada…</p>}

      <section className="control-section controls-add-section">
        <h3>Adicionar jogador</h3>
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
      </section>

      <section className="control-section">
        <h3>Limite de jogadores por time</h3>
        <p className="info-message subtle">
          Use o mesmo número ao formar time e ao calcular a próxima partida automática.
        </p>
        <div className="form-row">
          <label htmlFor="teamSize">Jogadores por time:</label>
          <input
            id="teamSize"
            type="number"
            data-testid="team-size-input"
            min="1"
            max="20"
            value={teamSize}
            onChange={(e) => {
              const next = teamSizeFromInput(e.target.value);
              if (next == null) {
                e.target.value = String(teamSize);
                return;
              }
              onTeamSizeChange(next);
            }}
            className="input-number"
          />
          <button
            type="button"
            onClick={() => onFormTeam(teamSize)}
            className={`btn btn-form-teams ${
              matchPhase === 'setup' && formTeamsReady ? 'btn-success' : 'btn-outline'
            }`}
            disabled={!canAct}
            data-testid="form-team-button"
          >
            Formar todos os times possíveis
          </button>
        </div>
      </section>

      <section className="control-section">
        <h3>Próxima partida</h3>
        <p className="info-message subtle">
          Agenda os dois primeiros times em campo que não estão bloqueados.
        </p>
        <button
          type="button"
          className="btn btn-outline"
          disabled={!canAct || hasScheduledMatch}
          onClick={() => onScheduleNext()}
          data-testid="schedule-next-button"
        >
          Agendar próxima partida
        </button>
      </section>

      <section className="control-section">
        <h3>Manutenção</h3>
        <p className="info-message subtle">
          Limpa referências órfãs entre times, partidas e estatísticas.
        </p>
        <button
          type="button"
          className="btn btn-outline"
          disabled={!canAct}
          onClick={() => setShowMaintenanceConfirm(true)}
        >
          Limpar referências
        </button>
        {showMaintenanceConfirm && (
          <ConfirmDialog
            title="Manutenção"
            message="Executar manutenção de dados agora?"
            confirmLabel="Confirmar"
            cancelLabel="Cancelar"
            onCancel={() => setShowMaintenanceConfirm(false)}
            onConfirm={() => {
              setShowMaintenanceConfirm(false);
              onRunMaintenance();
            }}
          />
        )}
      </section>
    </div>
  );
}
