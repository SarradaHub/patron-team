import React, { useEffect, useState } from 'react';
import {
  SCHEDULED_MATCH_TIMER_MAX_MINUTES,
  SCHEDULED_MATCH_TIMER_MIN_MINUTES,
} from '../api/indexeddb.js';
import { formatCountdownRemainingMs } from '../domain/countdownFormat.js';

/**
 * Faixa do cronômetro da partida agendada (área `timer` do grid operacional).
 */
export default function MatchTimerStrip({
  activeRoundId,
  timerMatchOptions = [],
  timerTargetMatchId,
  onTimerMatchChange,
  timerTargetMatch,
  clockNow,
  onTimerPresetStart,
  onTimerSetDuration,
  onTimerStart,
  onTimerClear,
}) {
  const [minDraft, setMinDraft] = useState('10');

  useEffect(() => {
    if (!timerTargetMatch) {
      setMinDraft('10');
      return;
    }
    setMinDraft(String(timerTargetMatch.timerDurationMinutes ?? 10));
  }, [timerTargetMatch?.id, timerTargetMatch?.timerDurationMinutes]);

  const canAct = Boolean(activeRoundId);
  const now = typeof clockNow === 'number' ? clockNow : Date.now();
  const timerRunning = Boolean(timerTargetMatch?.countdownEndsAt);
  const timerRemainingMs = timerTargetMatch?.countdownEndsAt
    ? new Date(timerTargetMatch.countdownEndsAt).getTime() - now
    : 0;
  const canUseTimer = canAct && timerTargetMatch;
  const needPickMatch = canAct && timerMatchOptions.length > 1 && !timerTargetMatchId;
  const targetLabel = timerMatchOptions.find((opt) => opt.id === timerTargetMatch?.id)?.label;

  const commitDurationDraft = () => {
    if (!timerTargetMatch || timerRunning) return;
    const n = parseInt(minDraft, 10);
    if (!Number.isFinite(n)) {
      setMinDraft(String(timerTargetMatch.timerDurationMinutes ?? 10));
      return;
    }
    const clamped = Math.min(
      SCHEDULED_MATCH_TIMER_MAX_MINUTES,
      Math.max(SCHEDULED_MATCH_TIMER_MIN_MINUTES, Math.round(n))
    );
    setMinDraft(String(clamped));
    onTimerSetDuration(timerTargetMatch.id, clamped);
  };

  const clockMs = timerRunning
    ? timerRemainingMs
    : (timerTargetMatch?.timerDurationMinutes ?? 10) * 60 * 1000;

  return (
    <section
      className="panel area-timer timer-strip controls-timer-section"
      data-testid="controls-timer-section"
      aria-labelledby="timer-strip-heading"
    >
      <div className="timer-main-row">
        <div className="timer-heading">
          <h2 id="timer-strip-heading">Cronômetro</h2>
          {targetLabel && <p className="timer-target">{targetLabel}</p>}
        </div>
        {canUseTimer && !needPickMatch && (
          <div
            className={`controls-timer-display${
              timerRunning && timerRemainingMs <= 0 ? ' controls-timer-display--expired' : ''
            }${timerRunning ? '' : ' controls-timer-display--idle'}`}
            data-testid="controls-timer-display"
            role="timer"
            aria-live="off"
          >
            {formatCountdownRemainingMs(clockMs)}
          </div>
        )}
        {canUseTimer && !needPickMatch && timerRunning && (
          <div className="timer-actions">
            {timerRemainingMs <= 0 && <span className="match-timer-hint">Tempo esgotado</span>}
            <button
              type="button"
              className="btn btn-outline"
              data-testid="controls-timer-clear"
              onClick={() => onTimerClear(timerTargetMatch.id)}
            >
              Zerar
            </button>
          </div>
        )}
      </div>

      {!canAct && <p className="info-message">Carregando rodada…</p>}
      {canAct && timerMatchOptions.length === 0 && (
        <p className="info-message">Agende uma partida na área Times para usar o cronômetro.</p>
      )}
      {canAct && timerMatchOptions.length > 1 && (
        <div className="form-row controls-timer-pick-row">
          <label htmlFor="controls-timer-match">Partida agendada</label>
          <select
            id="controls-timer-match"
            data-testid="controls-timer-match-select"
            className="input-text controls-timer-select"
            value={timerTargetMatchId || ''}
            onChange={(e) => onTimerMatchChange(e.target.value || null)}
          >
            <option value="">Escolha a partida…</option>
            {timerMatchOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {needPickMatch && (
        <p className="info-message warning-text">Selecione qual partida agendada usar no cronômetro.</p>
      )}
      {canUseTimer && !needPickMatch && !timerRunning && (
        <div className="timer-presets">
          {[5, 10, 15].map((m) => (
            <button
              key={m}
              type="button"
              className="btn btn-outline btn-sm"
              data-testid={`controls-timer-preset-${m}`}
              onClick={() => onTimerPresetStart(timerTargetMatch.id, m)}
            >
              {m} min e iniciar
            </button>
          ))}
          <label htmlFor="controls-timer-minutes" className="timer-custom-label">
            Duração (min)
            <input
              id="controls-timer-minutes"
              type="number"
              data-testid="controls-timer-minutes-input"
              className="input-number match-timer-minutes"
              min={SCHEDULED_MATCH_TIMER_MIN_MINUTES}
              max={SCHEDULED_MATCH_TIMER_MAX_MINUTES}
              value={minDraft}
              onChange={(e) => setMinDraft(e.target.value)}
              onBlur={commitDurationDraft}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            data-testid="controls-timer-save-duration"
            onClick={commitDurationDraft}
          >
            Salvar duração
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="controls-timer-start"
            onClick={() => onTimerStart(timerTargetMatch.id)}
          >
            Iniciar
          </button>
        </div>
      )}
    </section>
  );
}
