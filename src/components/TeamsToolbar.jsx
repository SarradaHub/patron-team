import React from 'react';
import { teamSizeFromInput } from '../domain/teamSize.js';

/**
 * Barra do card Times: tamanho, Formar times (primário), Agendar (outline) e Rebalancear.
 */
export default function TeamsToolbar({
  teamSize,
  onTeamSizeChange,
  onFormTeam = () => {},
  onScheduleNext = () => {},
  onRebalance = null,
  canAct = true,
  hasScheduledMatch = false,
  canRebalance = false,
}) {
  return (
    <div className="teams-toolbar" data-testid="teams-toolbar">
      <label className="teams-size-field" htmlFor="teamSize">
        <span className="field-label">Jogadores por time</span>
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
      </label>
      <div className="teams-toolbar-actions">
        <button
          type="button"
          onClick={() => onFormTeam(teamSize)}
          className="btn btn-primary btn-form-teams"
          disabled={!canAct}
          data-testid="form-team-button"
        >
          Formar times
        </button>
        <button
          type="button"
          className="btn btn-outline"
          disabled={!canAct || hasScheduledMatch}
          onClick={() => onScheduleNext()}
          data-testid="schedule-next-button"
        >
          Agendar próxima partida
        </button>
        {onRebalance && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!canRebalance}
            onClick={onRebalance}
            data-testid="rebalance-button"
            title="Redistribui os times em campo não bloqueados pelo nível técnico"
          >
            Rebalancear
          </button>
        )}
      </div>
    </div>
  );
}
