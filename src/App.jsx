import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import toast, { Toaster, useToasterStore } from 'react-hot-toast';
import useMediaQuery from './hooks/useMediaQuery.js';
import {
  addPlayer,
  formAllTeamsPossible,
  removePlayer,
  replaceFieldPlayerWith,
  swapRosterPlayer,
  restorePlayerToAvailable,
  scheduleMatch,
  finalizeMatch,
  updatePlayerProfile,
  updateTeamDisplayName,
  updateTeamRoster,
  updateScheduledMatchTeams,
  deleteMatch,
  deletePlayerPermanently,
  deleteTeam,
  teamDeleteBlockedByMatch,
  TEAM_IN_MATCH_DELETE_MESSAGE,
  exportData,
  importData,
  getPlayers,
  ensurePlayerRecord,
  upsertRosterPlayer,
  onChange,
  setActiveRoundId,
  updateRoundName,
  suggestNextMatchForRound,
  loadNightSnapshot,
  getDrawTiebreakerMode,
  runDatastoreMaintenance,
  toggleTeamBlocked,
  rebalanceTeams,
  setScheduledMatchTimerDuration,
  startScheduledMatchCountdown,
  clearScheduledMatchCountdown,
  recordQuickGoal,
  removeQuickGoal,
  updateQuickGoal,
  updateFinalizedMatchResult,
  movePlayerInQueue,
  restoreNightSnapshot,
  getMatchScoresForRound,
} from './api/indexeddb.js';
import { exportToSupabase } from './api/cloudExport.js';
import {
  deleteRemotePlayer,
  planRosterMerge,
  pullRemotePlayers,
  pushPlayers,
  registerPelada,
} from './api/peladaSync.js';
import { parseRoster, serializeRoster } from './domain/playerRosterFile.js';
import { findPlayerByName } from './domain/playerSearch.js';
import { supabase } from './lib/supabaseClient.js';
import { clearLocalAppCache } from './api/localDataClear.js';
import { sortWaitingTeamsForRound } from './domain/waitingQueueOrder.js';
import { buildTeamLabelById, labelMatchSide, matchSideName } from './domain/teamLabels.js';
import { matchPhase } from './domain/matchPhase.js';
import { skillByPlayerId } from './domain/skillLevel.js';
import { sortPlayersByQueueOrder } from './domain/queueOrder.js';
import QueueList from './components/QueueList.jsx';
import WaitingTeamsList from './components/WaitingTeamsList.jsx';
import GoalkeeperQueuePanel from './components/GoalkeeperQueuePanel.jsx';
import TeamCard from './components/TeamCard.jsx';
import MatchHistory from './components/MatchHistory.jsx';
import Controls from './components/Controls.jsx';
import AppHeader from './components/AppHeader.jsx';
import TeamsToolbar from './components/TeamsToolbar.jsx';
import CurrentMatchCard from './components/CurrentMatchCard.jsx';
import Disclosure from './components/Disclosure.jsx';
import MaintenancePanel from './components/MaintenancePanel.jsx';
import RoundStatistics from './components/RoundStatistics.jsx';
import PlayerStats from './components/PlayerStats.jsx';
import MatchStatsModal from './components/MatchStatsModal.jsx';
import DrawTiebreakerModal from './components/DrawTiebreakerModal.jsx';
import EditPlayerModal from './components/EditPlayerModal.jsx';
import EditTeamModal from './components/EditTeamModal.jsx';
import EditScheduledMatchModal from './components/EditScheduledMatchModal.jsx';
import SubstitutePicker from './components/SubstitutePicker.jsx';
import ConfirmDialog from './components/ConfirmDialog.jsx';
import MatchTimerStrip from './components/MatchTimerStrip.jsx';
import CloudPanel from './components/CloudPanel.jsx';
import MobileQuickAdd from './components/MobileQuickAdd.jsx';
import './styles.css';

function toastFinalized(saved) {
  toast.success(
    saved?.scheduleSkipped
      ? 'Partida finalizada. A próxima partida não foi criada.'
      : 'Partida finalizada.'
  );
}

const EMPTY_NIGHT = {
  players: [],
  teams: [],
  matches: [],
  rounds: [],
  activeRoundId: null,
  roundStatsRows: [],
  globalStatsRows: [],
  matchScores: {},
};

const UNDO_TOAST_MS = 6000;

const MAX_VISIBLE_TOASTS = 3;

const TOAST_OPTIONS = {
  className: 'app-toast',
  duration: 4000,
  style: {
    background: 'var(--cor-painel)',
    color: 'var(--cor-texto)',
    border: '1px solid var(--cor-borda)',
  },
};

export default function App() {
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const { toasts } = useToasterStore();
  useEffect(() => {
    toasts
      .filter((t) => t.visible)
      .slice(MAX_VISIBLE_TOASTS)
      .forEach((t) => toast.dismiss(t.id));
  }, [toasts]);
  const [night, setNight] = useState(EMPTY_NIGHT);
  const {
    players,
    teams,
    matches,
    rounds,
    activeRoundId,
    roundStatsRows,
    globalStatsRows,
    matchScores,
  } = night;
  const [statsModalMatch, setStatsModalMatch] = useState(null);
  const [activeTab, setActiveTab] = useState('queue');
  const [teamSize, setTeamSize] = useState(5);
  const [drawTiebreaker, setDrawTiebreaker] = useState(null);
  const [editPlayer, setEditPlayer] = useState(null);
  const [replacementRequest, setReplacementRequest] = useState(null);
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const [editTeam, setEditTeam] = useState(null);
  const [editTeamDefaultLabel, setEditTeamDefaultLabel] = useState('');
  const [editMatch, setEditMatch] = useState(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [timerTargetMatchId, setTimerTargetMatchId] = useState(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [cloudEmail, setCloudEmail] = useState(null);
  const [pendingSnapshot, setPendingSnapshot] = useState(null);
  const timerExpiredRef = useRef(new Set());
  const cloudEmailRef = useRef(null);
  const undoSnapshotRef = useRef(null);

  useEffect(() => {
    const id = setInterval(() => setClockNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeRoundId) {
      setTimerTargetMatchId(null);
      return;
    }
    const scheduled = matches.filter(
      (m) => m.status === 'scheduled' && m.roundId === activeRoundId
    );
    setTimerTargetMatchId((prev) => {
      if (prev && scheduled.some((m) => m.id === prev)) return prev;
      if (scheduled.length === 1) return scheduled[0].id;
      try {
        const stored = localStorage.getItem(`arjen-timer-match-${activeRoundId}`);
        if (stored && scheduled.some((m) => m.id === stored)) return stored;
      } catch {
        /* ignore */
      }
      return null;
    });
  }, [activeRoundId, matches]);

  useEffect(() => {
    for (const m of matches) {
      if (m.status !== 'scheduled' || !m.countdownEndsAt) {
        timerExpiredRef.current.delete(m.id);
        continue;
      }
      const rem = new Date(m.countdownEndsAt).getTime() - clockNow;
      if (rem <= 0 && !timerExpiredRef.current.has(m.id)) {
        timerExpiredRef.current.add(m.id);
        toast('Tempo esgotado.', { icon: '⏱️' });
      }
    }
  }, [matches, clockNow]);

  const refreshData = useCallback(async () => {
    try {
      const snap = await loadNightSnapshot();
      setNight({
        players: snap.players,
        teams: snap.teams,
        matches: snap.matches,
        rounds: snap.rounds,
        activeRoundId: snap.activeRoundId,
        roundStatsRows: snap.roundStats,
        globalStatsRows: snap.globalStats,
        matchScores: snap.matchScores,
      });
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
      toast.error('Erro ao carregar dados do banco.');
    }
  }, []);

  useEffect(() => {
    refreshData();
    const unsubscribe = onChange(() => {
      refreshData();
    });
    return unsubscribe;
  }, [refreshData]);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const email = data.session?.user?.email ?? null;
      cloudEmailRef.current = email;
      setCloudEmail(email);
    }).catch(() => {
      if (!active) return;
      cloudEmailRef.current = null;
      setCloudEmail(null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const email = session?.user?.email ?? null;
      cloudEmailRef.current = email;
      setCloudEmail(email);
    });
    return () => {
      active = false;
      data?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!cloudEmail) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const remote = await pullRemotePlayers();
        if (cancelled) return;
        const local = await getPlayers(false);
        const { toInsertLocal } = planRosterMerge(local, remote);
        for (const row of toInsertLocal) {
          if (cancelled) return;
          await ensurePlayerRecord(row);
        }
        if (cancelled) return;
        await pushPlayers(await getPlayers(false));
      } catch (err) {
        if (!cancelled) toast.error(`Nuvem: ${err.message}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cloudEmail]);

  const handleTimerMatchPick = useCallback((matchId) => {
    setTimerTargetMatchId(matchId || null);
    if (activeRoundId && matchId) {
      try {
        localStorage.setItem(`arjen-timer-match-${activeRoundId}`, matchId);
      } catch {
        /* ignore */
      }
    }
  }, [activeRoundId]);

  const handleTimerPresetStart = useCallback(
    async (matchId, minutes) => {
      try {
        await setScheduledMatchTimerDuration(matchId, minutes);
        await startScheduledMatchCountdown(matchId);
        toast.success('Cronômetro iniciado.');
        await refreshData();
      } catch (err) {
        toast.error(err.message);
      }
    },
    [refreshData]
  );

  const teamsInField = teams.filter((t) => t.status === 'in_field');
  const globalStatsByPlayerId = useMemo(
    () => Object.fromEntries((globalStatsRows || []).map((row) => [row.playerId, row])),
    [globalStatsRows]
  );
  const playersForGlobalStats = useMemo(
    () =>
      players.map((player) => {
        const statRow = globalStatsByPlayerId[player.id] || {};
        return {
          ...player,
          goals: statRow.goals || 0,
          assists: statRow.assists || 0,
          wins: statRow.wins || 0,
          draws: statRow.draws || 0,
          losses: statRow.losses || 0,
          matches: statRow.matches || 0,
        };
      }),
    [players, globalStatsByPlayerId]
  );
  const fifoWaitingTeams = useMemo(
    () =>
      activeRoundId
        ? sortWaitingTeamsForRound(teams, activeRoundId, players, teamSize)
        : [],
    [teams, activeRoundId, players, teamSize]
  );
  const waitingQueueIndexByTeamId = useMemo(
    () =>
      Object.fromEntries(fifoWaitingTeams.map((team, index) => [team.id, index + 1])),
    [fifoWaitingTeams]
  );
  const teamLabelById = useMemo(
    () => buildTeamLabelById(teamsInField, fifoWaitingTeams),
    [teamsInField, fifoWaitingTeams]
  );

  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);

  const timerMatchOptions = useMemo(() => {
    if (!activeRoundId) return [];
    return matches
      .filter((m) => m.status === 'scheduled' && m.roundId === activeRoundId)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .map((m) => ({
        id: m.id,
        label: `${labelMatchSide(m.teamA, 'A', teamById, m, teamLabelById)} × ${labelMatchSide(
          m.teamB,
          'B',
          teamById,
          m,
          teamLabelById
        )}`,
      }));
  }, [matches, activeRoundId, teamById, teamLabelById]);

  const timerTargetMatch = useMemo(() => {
    if (!timerTargetMatchId) return null;
    return (
      matches.find((m) => m.id === timerTargetMatchId && m.status === 'scheduled') ?? null
    );
  }, [matches, timerTargetMatchId]);

  const linePlayers = useMemo(
    () => sortPlayersByQueueOrder(players.filter((p) => !p.goalkeeperOnly)),
    [players]
  );
  const playerFilaNumberById = useMemo(
    () => Object.fromEntries(linePlayers.map((p, i) => [p.id, i + 1])),
    [linePlayers]
  );
  const skillById = useMemo(() => skillByPlayerId(globalStatsRows), [globalStatsRows]);
  const tiredPlayers = useMemo(() => linePlayers.filter((p) => p.status === 'tired'), [linePlayers]);

  const linePlayersWithoutTeam = useMemo(() => {
    if (!activeRoundId) return 0;
    const onRoster = new Set();
    for (const t of teams) {
      if (t.roundId !== activeRoundId) continue;
      if (t.status !== 'in_field' && t.status !== 'waiting') continue;
      for (const pid of t.players || []) onRoster.add(pid);
    }
    let n = 0;
    for (const p of players) {
      if (p.goalkeeperOnly) continue;
      if (p.status === 'tired') continue;
      if (!onRoster.has(p.id)) n += 1;
    }
    return n;
  }, [activeRoundId, teams, players]);

  const handleSelectRound = async (roundId) => {
    try {
      await setActiveRoundId(roundId);
      await refreshData();
      toast.success('Rodada ativa alterada.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRenameRound = async (roundId, name) => {
    try {
      await updateRoundName(roundId, name);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const mirrorRoster = async (task) => {
    if (!cloudEmailRef.current) return;
    try {
      await task();
    } catch (err) {
      toast.error(`Nuvem: ${err.message}`);
    }
  };

  const loadRemotePlayers = useCallback(() => pullRemotePlayers(), []);

  const findRegisteredPlayer = async (name) => {
    const local = findPlayerByName(players, name);
    if (local || !cloudEmailRef.current) return local;
    try {
      return findPlayerByName(await pullRemotePlayers(), name);
    } catch {
      return null;
    }
  };

  const handleAddPlayer = async (name, options = {}) => {
    const registered = await findRegisteredPlayer(name);
    if (registered) {
      toast.error(`"${registered.name}" já está cadastrado. Selecione o jogador na lista.`);
      return false;
    }
    try {
      const created = await addPlayer(name, options);
      const mirrored = mirrorRoster(() => pushPlayers([created]));
      toast.success(
        options.goalkeeperOnly
          ? `Goleiro "${name}" adicionado (só lista de goleiros).`
          : `Jogador ${name} entrou na fila`
      );
      await refreshData();
      await mirrored;
      return true;
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
      return false;
    }
  };

  const handleAddExistingPlayer = async (player) => {
    if (players.some((p) => p.id === player.id)) {
      toast(`${player.name} já está no elenco.`);
      return true;
    }
    try {
      await ensurePlayerRecord(player);
      toast.success(`Jogador ${player.name} entrou na fila`);
      await refreshData();
      return true;
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
      return false;
    }
  };

  const playerPickerProps = {
    players,
    loadRemotePlayers: cloudEmail ? loadRemotePlayers : null,
    onAddPlayer: handleAddPlayer,
    onAddExistingPlayer: handleAddExistingPlayer,
  };

  const playerNameById = (id) => players.find((p) => p.id === id)?.name || 'Jogador';

  const handleQuickGoal = async (match, { teamId, scorerId, assistId }) => {
    if (!scorerId) {
      toast.error('Selecione quem marcou o gol.');
      return false;
    }
    try {
      const event = await recordQuickGoal(match.id, { teamId, scorerId, assistId });
      const scorer = playerNameById(event.scorerId);
      toast.success(
        event.assistId
          ? `Gol de ${scorer} (assist. ${playerNameById(event.assistId)}).`
          : `Gol de ${scorer}.`
      );
      await refreshData();
      return true;
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
      return false;
    }
  };

  const handleRemoveQuickGoal = async (match, event) => {
    try {
      await removeQuickGoal(match.id, event.id);
      toast.success(`Gol de ${playerNameById(event.scorerId)} removido.`);
      await refreshData();
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
    }
  };

  const handleUpdateQuickGoal = async (match, event, { scorerId, assistId }) => {
    if (!scorerId) {
      toast.error('Selecione quem marcou o gol.');
      return false;
    }
    try {
      const saved = await updateQuickGoal(match.id, event.id, { scorerId, assistId });
      toast.success(`Gol corrigido: ${playerNameById(saved.scorerId)}.`);
      await refreshData();
      return true;
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
      return false;
    }
  };

  const handleCorrectResult = async (match, result) => {
    if (match.result === result) return;
    try {
      await updateFinalizedMatchResult(match.id, result);
      toast.success(`Resultado corrigido: ${resultToastText(match, result, matchScores[match.id])}.`);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleFormTeam = async (size) => {
    if (!activeRoundId) return;
    try {
      const teams = await formAllTeamsPossible(size, activeRoundId);
      const n = teams[0]?.players?.length ?? size;
      if (teams.length === 1) {
        toast.success(`Time de ${n} jogadores formado!`);
      } else {
        toast.success(`${teams.length} times formados (${n} jogadores cada)!`);
      }
      await refreshData();
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
    }
  };

  const handleScheduleNext = async () => {
    if (!activeRoundId) return;
    try {
      const s = await suggestNextMatchForRound(activeRoundId, teamSize);
      if (!s.ok) {
        toast.error(s.error);
        return;
      }
      await scheduleMatch(activeRoundId, s.teamAId, s.teamBId, { teamSize });
      toast.success('Partida agendada. Edite stats e finalize no histórico.');
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const resultToastText = (match, result, score = { scoreA: 0, scoreB: 0 }) => {
    const placar = `(${score.scoreA}×${score.scoreB})`;
    if (result === 'draw') return `Empate registrado ${placar}`;
    const winner = matchSideName(match, result === 'A_win' ? 'A' : 'B', teamById, teamLabelById);
    return `Vitória: ${winner} ${placar}`;
  };

  const handleUndoResult = async (toastId) => {
    const snapshot = undoSnapshotRef.current;
    toast.dismiss(toastId);
    if (!snapshot) return;
    undoSnapshotRef.current = null;
    try {
      await restoreNightSnapshot(snapshot);
      await refreshData();
      toast.success('Resultado desfeito. Partida restaurada em campo.');
    } catch (err) {
      toast.error(`Erro ao desfazer: ${err.message}`);
    }
  };

  const showResultToast = (text) => {
    const content = (t) => (
      <span className="undo-toast">
        <span className="undo-toast-text">{text}</span>
        <button
          type="button"
          className="btn btn-outline undo-toast-btn"
          data-testid="undo-result-button"
          onClick={() => handleUndoResult(t.id)}
          onFocus={() => toast(content, { id: t.id, duration: Infinity })}
          onBlur={() => toast(content, { id: t.id, duration: UNDO_TOAST_MS })}
        >
          Desfazer
        </button>
      </span>
    );
    toast(content, { id: 'result-undo', duration: UNDO_TOAST_MS });
  };

  const handleFinalizeScheduled = async (matchId, result, tiebreakerWinnerTeamId = null) => {
    const match = matches.find((m) => m.id === matchId);
    const undoable = Boolean(match) && !tiebreakerWinnerTeamId;
    try {
      const snapshot = undoable ? await exportData() : null;
      const scores = undoable ? await getMatchScoresForRound(match.roundId) : {};
      const saved = await finalizeMatch(matchId, result, { teamSize, tiebreakerWinnerTeamId });
      if (undoable) {
        undoSnapshotRef.current = snapshot;
        const skipped = saved?.scheduleSkipped ? ' A próxima partida não foi criada.' : '';
        showResultToast(`${resultToastText(match, result, scores[matchId])}${skipped}`);
      } else {
        toastFinalized(saved);
      }
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRequestDraw = async (match) => {
    if (!activeRoundId) return;
    try {
      const mode = await getDrawTiebreakerMode(activeRoundId, teamSize);
      if (mode) {
        setDrawTiebreaker({ match, mode });
        return;
      }
      await handleFinalizeScheduled(match.id, 'draw');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleTiebreakerPick = async (winnerTeamId) => {
    if (!drawTiebreaker) return;
    try {
      const saved = await finalizeMatch(drawTiebreaker.match.id, 'draw', {
        teamSize,
        tiebreakerWinnerTeamId: winnerTeamId,
      });
      toastFinalized(saved);
      setDrawTiebreaker(null);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRemovePlayer = async (playerId, reason, substitute) => {
    try {
      const { substituted } = await removePlayer(
        playerId,
        reason,
        substitute,
        activeRoundId,
        teamSize
      );
      toast.success(
        substituted
          ? 'Cansado registrado — substituto entrou a partir do próximo time na fila.'
          : 'Jogador marcado como cansado.'
      );
      await refreshData();
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
    }
  };

  const replacementCandidates = (player) => {
    const team = teams.find(
      (item) =>
        item.roundId === activeRoundId &&
        (item.players || []).some((id) => String(id) === String(player.id))
    );
    const onTeam = new Set((team?.players || []).map((id) => String(id)));
    return linePlayers.filter(
      (candidate) =>
        String(candidate.id) !== String(player.id) &&
        !candidate.goalkeeperOnly &&
        candidate.status === 'available' &&
        !onTeam.has(String(candidate.id))
    );
  };

  const handleFieldTired = (player) => {
    const candidates = replacementCandidates(player);
    if (candidates.length === 0) {
      handleRemovePlayer(player.id, 'tired', false);
      return;
    }
    setReplacementRequest({ player, mode: 'tired', candidates });
  };

  const handleSubstitute = (player) => {
    setReplacementRequest({
      player,
      mode: 'swap',
      candidates: replacementCandidates(player),
    });
  };

  const handleReplacementPick = async (replacement) => {
    const request = replacementRequest;
    setReplacementRequest(null);
    if (!request) return;
    try {
      if (request.mode === 'tired') {
        await replaceFieldPlayerWith(request.player.id, replacement.id, activeRoundId, teamSize);
        toast.success(`Cansado registrado — ${replacement.name} entrou no lugar.`);
      } else {
        await swapRosterPlayer(request.player.id, replacement.id, activeRoundId, teamSize);
        toast.success(`${request.player.name} voltou para a posição de ${replacement.name} na fila.`);
      }
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleMovePlayer = async (player, direction, orderedIds = linePlayers.map((p) => p.id)) => {
    try {
      await movePlayerInQueue(player.id, direction, orderedIds);
      await refreshData();
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
    }
  };

  const handleRestorePlayer = async (playerId) => {
    try {
      await restorePlayerToAvailable(playerId);
      toast.success('Jogador liberado e colocado no fim da fila.');
      await refreshData();
    } catch (err) {
      toast.error(`Erro: ${err.message}`);
    }
  };

  const handleSavePlayerName = async (playerId, payload) => {
    try {
      await updatePlayerProfile(playerId, payload);
      toast.success('Jogador atualizado.');
      setEditPlayer(null);
      await refreshData();
      await mirrorRoster(async () => pushPlayers(await getPlayers(false)));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRunMaintenance = async () => {
    try {
      const summary = await runDatastoreMaintenance();
      const ghost = summary.requeuedGhostInField ?? 0;
      toast.success(
        `GC finalizado: ${summary.removedStats} stats removidas, ${summary.scrubbedTeamPlayerSlots} vínculos limpos${ghost ? `, ${ghost} jog. in_field recolocados` : ''}.`
      );
      await refreshData();
    } catch (err) {
      toast.error(`Falha na manutenção: ${err.message}`);
    }
  };

  const handleSaveTeam = async (teamId, { displayName, playerIds }) => {
    try {
      await updateTeamDisplayName(teamId, displayName);
      const orig =
        teams.find((x) => x.id === teamId)?.players ?? editTeam?.players ?? [];
      const rosterChanged = JSON.stringify(playerIds) !== JSON.stringify(orig);
      if (rosterChanged) {
        if (!activeRoundId) {
          toast.error('Selecione uma rodada.');
          return;
        }
        await updateTeamRoster(teamId, playerIds, activeRoundId, { teamSize });
      }
      toast.success('Time atualizado.');
      setEditTeam(null);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSaveScheduledTeams = async (matchId, teamAId, teamBId) => {
    try {
      await updateScheduledMatchTeams(matchId, teamAId, teamBId, { teamSize });
      toast.success('Times da partida atualizados.');
      setEditMatch(null);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleBlock = async (teamId) => {
    try {
      await toggleTeamBlocked(teamId);
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeletePlayerPermanent = (playerId) => {
    setPendingConfirm({
      title: 'Excluir jogador',
      message:
        'Excluir este jogador para sempre? Remove de times, stats por partida e não dá para desfazer.',
      run: async () => {
        await deletePlayerPermanently(playerId);
        toast.success('Jogador excluído.');
        setEditPlayer(null);
        await refreshData();
        await mirrorRoster(() => deleteRemotePlayer(playerId));
      },
    });
  };

  const handleGoalkeeperPanelDelete = (player) => {
    if (player.goalkeeperOnly) {
      setPendingConfirm({
        title: 'Excluir goleiro',
        message: 'Excluir este goleiro (cadastro só goleiro)? Não dá para desfazer.',
        run: async () => {
          await deletePlayerPermanently(player.id);
          toast.success('Goleiro excluído.');
          await refreshData();
          await mirrorRoster(() => deleteRemotePlayer(player.id));
        },
      });
      return;
    }
    setPendingConfirm({
      title: 'Remover da lista de goleiros',
      message: 'Remover da lista de goleiros? O jogador continua na fila de linha.',
      run: async () => {
        await updatePlayerProfile(player.id, { preferGoalkeeper: false });
        toast.success('Removido da lista de goleiros.');
        await refreshData();
        await mirrorRoster(async () => pushPlayers(await getPlayers(false)));
      },
    });
  };

  const handleDeleteTeam = async (teamId) => {
    try {
      if (await teamDeleteBlockedByMatch(teamId)) {
        toast.error(TEAM_IN_MATCH_DELETE_MESSAGE);
        return;
      }
    } catch (err) {
      toast.error(err.message);
      return;
    }
    setPendingConfirm({
      title: 'Excluir time',
      message:
        'Excluir este time? Jogadores voltam só à fila (cadastro intacto). Não dá para desfazer.',
      run: async () => {
        await deleteTeam(teamId);
        toast.success('Time excluído.');
        setEditTeam(null);
        await refreshData();
      },
    });
  };

  const handleDeleteMatch = (matchId, status) => {
    const msg =
      status === 'scheduled'
        ? 'Excluir partida agendada e rascunho de stats?'
        : 'Excluir partida finalizada e todas as stats desta partida? Não dá para desfazer.';
    setPendingConfirm({
      title: 'Excluir partida',
      message: msg,
      run: async () => {
        await deleteMatch(matchId);
        toast.success('Partida excluída.');
        setStatsModalMatch((m) => (m?.id === matchId ? null : m));
        setEditMatch((m) => (m?.id === matchId ? null : m));
        await refreshData();
      },
    });
  };

  const runPendingConfirm = async () => {
    const pending = pendingConfirm;
    setPendingConfirm(null);
    if (!pending) return;
    try {
      await pending.run();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSetMatchTimerDuration = async (matchId, minutes) => {
    try {
      await setScheduledMatchTimerDuration(matchId, minutes);
      toast.success('Duração salva.');
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleStartMatchCountdown = async (matchId) => {
    try {
      await startScheduledMatchCountdown(matchId);
      toast.success('Cronômetro iniciado.');
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleClearMatchCountdown = async (matchId) => {
    try {
      await clearScheduledMatchCountdown(matchId);
      toast.success('Cronômetro zerado.');
      await refreshData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const sendCloudExport = async (data) => {
    try {
      const result = await exportToSupabase(data);
      if (result?.duplicate) {
        toast.success('Exportação já registrada (idempotente).');
      } else {
        toast.success('Dados enviados para a nuvem!');
      }
    } catch (err) {
      console.error('handleExport:', err);
      toast.error(`Erro ao exportar: ${err.message}`);
    }
  };

  const handleCloudSignIn = async (email, password) => {
    try {
      if (!supabase) {
        setLoginError(
          'Supabase não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY.'
        );
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data?.session) {
        setLoginError(error?.message || 'Não foi possível entrar.');
        return;
      }
      const signedInEmail = data.session.user?.email || email.trim();
      cloudEmailRef.current = signedInEmail;
      setCloudEmail(signedInEmail);
      setLoginOpen(false);
      setLoginError('');
      if (pendingSnapshot) {
        const snapshot = pendingSnapshot;
        setPendingSnapshot(null);
        await sendCloudExport(snapshot);
      }
    } catch (err) {
      setLoginError(err?.message || 'Não foi possível entrar.');
    }
  };

  const handleSignOut = async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        toast.error(`Erro ao sair: ${error.message}`);
        return;
      }
    }
    cloudEmailRef.current = null;
    setCloudEmail(null);
    setLoginOpen(false);
    setLoginError('');
  };

  const handleExport = async () => {
    try {
      const data = await exportData();
      if (!cloudEmailRef.current) {
        setPendingSnapshot(data);
        setLoginError('');
        setLoginOpen(true);
        return;
      }
      setLoginOpen(false);
      await sendCloudExport(data);
    } catch (err) {
      console.error('handleExport:', err);
      toast.error(`Erro ao exportar: ${err.message}`);
    }
  };

  const handleImport = async (json) => {
    try {
      await importData(json);
      toast.success('Dados importados com sucesso!');
      await refreshData();
      await mirrorRoster(async () => pushPlayers(await getPlayers(false)));
    } catch (err) {
      toast.error(`Erro ao importar: ${err.message}`);
    }
  };

  const handleExportPlayers = async () => {
    try {
      const data = serializeRoster(await getPlayers(false));
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jogadores-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Jogadores baixados.');
    } catch (err) {
      toast.error(`Erro ao baixar jogadores: ${err.message}`);
    }
  };

  const handleImportPlayers = async (json) => {
    try {
      const rows = parseRoster(json);
      for (const row of rows) await upsertRosterPlayer(row);
      toast.success('Jogadores carregados neste aparelho.');
      await refreshData();
      if (!cloudEmailRef.current) {
        setLoginOpen(true);
        toast('Entre para enviar o elenco à nuvem.');
        return;
      }
      await mirrorRoster(async () => pushPlayers(await getPlayers(false)));
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRegisterPelada = async () => {
    try {
      const local = await getPlayers(false);
      await registerPelada(local);
      toast.success(`Pelada de hoje registrada (${local.length} jogadores).`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleClearLocalCache = async () => {
    try {
      await clearLocalAppCache();
      setStatsModalMatch(null);
      setTimerTargetMatchId(null);
      await refreshData();
      toast.success('Cache local da noite limpo');
    } catch (err) {
      console.error('handleClearLocalCache:', err);
      toast.error(`Erro ao limpar cache: ${err.message}`);
    }
  };

  const rosterPlayerIds = new Set();
  for (const team of teams) {
    if (team.roundId !== activeRoundId) continue;
    for (const id of team.players || []) rosterPlayerIds.add(id);
  }

  const scheduledInRound = matches.filter(
    (m) => m.status === 'scheduled' && m.roundId === activeRoundId
  );
  const finalizedMatches = matches.filter(
    (m) => m.status === 'finalized' && m.roundId === activeRoundId
  );
  const sideMatch =
    scheduledInRound.find((m) => m.id === timerTargetMatchId) || scheduledInRound[0] || null;
  const sideByTeamId = {};
  if (sideMatch?.teamA) sideByTeamId[sideMatch.teamA] = 'a';
  if (sideMatch?.teamB) sideByTeamId[sideMatch.teamB] = 'b';

  const phase = matchPhase(matches, activeRoundId, clockNow);
  const activeRound = rounds.find((r) => r.id === activeRoundId);
  const rebalanceReady = teamsInField.filter((t) => !t.isBlocked).length >= 2;
  const tabs = [
    { id: 'queue', label: 'Fila e partidas', count: linePlayers.length },
    { id: 'round', label: 'Estatísticas da rodada', count: finalizedMatches.length },
    { id: 'global', label: 'Estatísticas globais', count: playersForGlobalStats.length },
  ];

  const matchListProps = {
    teams,
    teamLabelById,
    matchScores,
    players,
    onEditStats: (m) => setStatsModalMatch(m),
    onDeleteMatch: handleDeleteMatch,
    onQuickGoal: handleQuickGoal,
    onRemoveQuickGoal: handleRemoveQuickGoal,
    onUpdateQuickGoal: handleUpdateQuickGoal,
  };

  const openTeamEditor = (team, label) => {
    setEditTeam(team);
    setEditTeamDefaultLabel(label);
  };

  const askRebalance = () =>
    setPendingConfirm({
      title: 'Rebalancear',
      message:
        'Redistribuir os jogadores dos times em campo não bloqueados pelo nível técnico (G + A + 3×V + E)?',
      run: async () => {
        await rebalanceTeams(activeRoundId);
        toast.success('Times rebalanceados pelo nível técnico.');
        await refreshData();
      },
    });

  const handleTabKeyDown = (event, index) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    setActiveTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };

  return (
    <div className="app-container" data-match-phase={phase}>
      <Toaster
        position={isDesktop ? 'bottom-left' : 'top-center'}
        containerClassName="app-toaster"
        toastOptions={TOAST_OPTIONS}
      />

      <AppHeader
        matchPhase={phase}
        rounds={rounds}
        activeRoundId={activeRoundId}
        onSelectRound={handleSelectRound}
        onRenameRound={handleRenameRound}
        onSignOut={supabase ? handleSignOut : null}
      />

      <nav className="tabs-bar" aria-label="Seções">
        <div className="tabs-inner" role="tablist">
          {tabs.map((tab, index) => (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls="app-tabpanel"
              tabIndex={activeTab === tab.id ? 0 : -1}
              data-testid={`tab-${tab.id}`}
              className={`tab-btn${activeTab === tab.id ? ' tab-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              <span className="tab-label">{tab.label}</span>
              <span className="tab-badge" data-testid={`tab-badge-${tab.id}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </nav>

      <div id="app-tabpanel" role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'queue' ? (
          <main className="app-main operational-grid">
            <MatchTimerStrip
              activeRoundId={activeRoundId}
              timerMatchOptions={timerMatchOptions}
              timerTargetMatchId={timerTargetMatchId}
              onTimerMatchChange={handleTimerMatchPick}
              timerTargetMatch={timerTargetMatch}
              clockNow={clockNow}
              onTimerPresetStart={handleTimerPresetStart}
              onTimerSetDuration={handleSetMatchTimerDuration}
              onTimerStart={handleStartMatchCountdown}
              onTimerClear={handleClearMatchCountdown}
            />

            <CurrentMatchCard
              scheduledMatches={scheduledInRound}
              canAct={Boolean(activeRoundId)}
              canSchedule
              onFormTeam={() => handleFormTeam(teamSize)}
              onScheduleNext={handleScheduleNext}
              onEditScheduledMatch={(m) => setEditMatch(m)}
              onFinalizeResult={(match, result) => {
                if (result === 'draw') handleRequestDraw(match);
                else handleFinalizeScheduled(match.id, result);
              }}
              {...matchListProps}
            />

            <Controls {...playerPickerProps} activeRoundId={activeRoundId} />

            <section className="panel area-teams teams-card" aria-labelledby="teams-heading">
              <div className="panel-header">
                <div className="panel-title-group">
                  <span className="panel-kicker">Em campo e próximos</span>
                  <h2 id="teams-heading" className="panel-title">
                    Times
                  </h2>
                </div>
              </div>
              <TeamsToolbar
                teamSize={teamSize}
                onTeamSizeChange={setTeamSize}
                onFormTeam={handleFormTeam}
                onScheduleNext={handleScheduleNext}
                onRebalance={askRebalance}
                canAct={Boolean(activeRoundId)}
                hasScheduledMatch={timerMatchOptions.length > 0}
                canRebalance={rebalanceReady}
              />
              {linePlayersWithoutTeam > 0 && linePlayersWithoutTeam < teamSize && (
                <p className="info-message subtle">
                  {linePlayersWithoutTeam} jogador(es) sem time — faltam{' '}
                  {teamSize - linePlayersWithoutTeam} para formar outro.
                </p>
              )}
              <div className="teams-in-field-panel" data-testid="teams-in-field-panel">
                <h2 className="subpanel-title">Times em campo ({teamsInField.length})</h2>
                {teamsInField.length === 0 ? (
                  <p className="empty-message">Nenhum time em campo. Use Formar times.</p>
                ) : (
                  <div className="teams-grid teams-grid-in-field">
                    {teamsInField.map((team) => (
                      <TeamCard
                        key={team.id}
                        team={team}
                        allPlayers={players}
                        playerFilaNumberById={playerFilaNumberById}
                        label={teamLabelById[team.id] || 'Time'}
                        side={sideByTeamId[team.id]}
                        onEditTeam={openTeamEditor}
                        onDeleteTeam={handleDeleteTeam}
                        onToggleBlock={handleToggleBlock}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="teams-waiting-panel" data-testid="teams-waiting-panel">
                <h2 className="subpanel-title">Próximos na fila ({fifoWaitingTeams.length})</h2>
                <WaitingTeamsList
                  teams={fifoWaitingTeams}
                  allPlayers={players}
                  teamLabelById={teamLabelById}
                  sideByTeamId={sideByTeamId}
                  playerFilaNumberById={playerFilaNumberById}
                  waitingQueueIndexByTeamId={waitingQueueIndexByTeamId}
                  onEditTeam={openTeamEditor}
                  onDeleteTeam={handleDeleteTeam}
                />
              </div>
            </section>

            <section className="panel area-queue queue-card" aria-labelledby="queue-heading">
              <div className="panel-header">
                <div className="panel-title-group">
                  <span className="panel-kicker">Setas mudam a posição</span>
                  <h2 id="queue-heading" className="panel-title">
                    Ordem de chegada e goleiros
                  </h2>
                </div>
              </div>
              <QueueList
                players={linePlayers}
                onRemove={handleRemovePlayer}
                onFieldTired={handleFieldTired}
                onSubstitute={handleSubstitute}
                rosterPlayerIds={rosterPlayerIds}
                onEditPlayer={(p) => setEditPlayer(p)}
                onDeletePlayer={handleDeletePlayerPermanent}
                onMove={handleMovePlayer}
                skillById={skillById}
                waitingTeams={fifoWaitingTeams}
              />
              <GoalkeeperQueuePanel
                players={players}
                onDeletePlayer={handleGoalkeeperPanelDelete}
                onMove={handleMovePlayer}
              />
            </section>

            <section
              className="panel area-unavailable unavailable-summary"
              data-testid="unavailable-summary"
              aria-labelledby="unavailable-heading"
            >
              <div className="panel-header">
                <div className="panel-title-group">
                  <span className="panel-kicker">Fora da fila</span>
                  <h2 id="unavailable-heading" className="panel-title">
                    Indisponíveis
                  </h2>
                </div>
              </div>
              <p className="unavailable-summary-line" aria-live="polite">
                <span className="badge badge-warning unavailable-stat-tired">
                  <strong>{tiredPlayers.length}</strong> cansados
                </span>
                <span
                  className="badge badge-neutral unavailable-stat-without-team"
                  title={
                    activeRoundId
                      ? 'Jogadores de linha disponíveis (não cansados, não só-goleiro) sem time em campo ou na fila de espera desta rodada'
                      : 'Selecione uma rodada'
                  }
                >
                  <strong>{linePlayersWithoutTeam}</strong> sem time
                </span>
              </p>
              {tiredPlayers.length > 0 && (
                <ul className="unavailable-list">
                  {tiredPlayers.map((player) => (
                    <li key={player.id} className="unavailable-item">
                      <span className="player-name">{player.name}</span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm btn-queue-restore"
                        onClick={() => handleRestorePlayer(player.id)}
                        title="Volta como disponível no fim da fila"
                      >
                        Liberar cansaço
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="area-advanced advanced-stack">
              <Disclosure
                title={`Histórico de partidas (${finalizedMatches.length})`}
                hint="Finalizadas: editar jogo, gols e resultado"
                defaultOpen
                testId="history-details"
              >
                <MatchHistory
                  bare
                  matches={finalizedMatches}
                  testId="history-panel"
                  emptyMessage="Nenhuma partida finalizada nesta rodada."
                  onCorrectResult={handleCorrectResult}
                  {...matchListProps}
                />
              </Disclosure>
              <Disclosure
                title="Nuvem, backup e restore"
                hint={cloudEmail ? `Conectado como ${cloudEmail}` : 'Enviar estatísticas da rodada'}
                forceOpen={loginOpen}
                testId="cloud-details"
              >
                <CloudPanel
                  onExport={handleExport}
                  onImport={handleImport}
                  onExportPlayers={handleExportPlayers}
                  onImportPlayers={handleImportPlayers}
                  onRegisterPelada={handleRegisterPelada}
                  loginOpen={loginOpen}
                  loginError={loginError}
                  cloudEmail={cloudEmail}
                  onCloudSignIn={handleCloudSignIn}
                />
              </Disclosure>
              <Disclosure title="Manutenção" hint="Referências e cache local" testId="maintenance-details">
                <MaintenancePanel
                  onRunMaintenance={handleRunMaintenance}
                  onClearLocalCache={handleClearLocalCache}
                  disabled={!activeRoundId}
                />
              </Disclosure>
            </div>
          </main>
        ) : activeTab === 'round' ? (
          <main className="app-main-stats">
            <RoundStatistics
              rows={roundStatsRows}
              finalizedMatches={finalizedMatches.length}
              roundName={activeRound?.name || 'rodada'}
            />
          </main>
        ) : (
          <main className="app-main-stats">
            <PlayerStats players={playersForGlobalStats} />
          </main>
        )}
      </div>

      {activeTab === 'queue' && (
        <MobileQuickAdd {...playerPickerProps} disabled={!activeRoundId} />
      )}

      {statsModalMatch && activeRoundId && (
        <MatchStatsModal
          match={statsModalMatch}
          teams={teams}
          teamLabelById={teamLabelById}
          allPlayers={players}
          roundId={activeRoundId}
          onClose={() => setStatsModalMatch(null)}
          onSaved={() => {
            toast.success('Stats salvas.');
            refreshData();
          }}
          onFinalizeFromStats={
            statsModalMatch.status === 'scheduled'
              ? (result) => handleFinalizeScheduled(statsModalMatch.id, result)
              : undefined
          }
          onRequestDrawFromStats={
            statsModalMatch.status === 'scheduled'
              ? () => handleRequestDraw(statsModalMatch)
              : undefined
          }
          onCorrectResult={
            statsModalMatch.status === 'finalized'
              ? (result) => handleCorrectResult(statsModalMatch, result)
              : undefined
          }
        />
      )}

      {drawTiebreaker && (
        <DrawTiebreakerModal
          match={drawTiebreaker.match}
          mode={drawTiebreaker.mode}
          teams={teams}
          teamLabelById={teamLabelById}
          onPick={handleTiebreakerPick}
          onCancel={() => setDrawTiebreaker(null)}
        />
      )}

      {pendingConfirm && (
        <ConfirmDialog
          title={pendingConfirm.title}
          message={pendingConfirm.message}
          confirmLabel="Confirmar"
          cancelLabel="Cancelar"
          onCancel={() => setPendingConfirm(null)}
          onConfirm={runPendingConfirm}
        />
      )}

      {replacementRequest && (
        <SubstitutePicker
          title={replacementRequest.mode === 'tired' ? 'Quem entra no lugar?' : 'Substituir'}
          message={
            replacementRequest.mode === 'tired'
              ? `${replacementRequest.player.name} fica cansado. Escolha quem entra (ordem da fila).`
              : `${replacementRequest.player.name} volta para a posição desse jogador na fila.`
          }
          candidates={replacementRequest.candidates}
          queuePositionById={playerFilaNumberById}
          onPick={handleReplacementPick}
          onCancel={() => setReplacementRequest(null)}
        />
      )}

      {editPlayer && (
        <EditPlayerModal
          player={editPlayer}
          skill={skillById.get(String(editPlayer.id)) || 0}
          onClose={() => setEditPlayer(null)}
          onSave={handleSavePlayerName}
          onDelete={handleDeletePlayerPermanent}
        />
      )}

      {editTeam && (
        <EditTeamModal
          team={editTeam}
          defaultLabel={editTeamDefaultLabel}
          allPlayers={players}
          roundTeams={teams}
          teamSize={teamSize}
          onClose={() => setEditTeam(null)}
          onSave={handleSaveTeam}
          onDelete={handleDeleteTeam}
        />
      )}

      {editMatch && activeRoundId && (
        <EditScheduledMatchModal
          match={editMatch}
          teams={teams}
          teamLabelById={teamLabelById}
          teamSize={teamSize}
          onClose={() => setEditMatch(null)}
          onSave={handleSaveScheduledTeams}
        />
      )}
    </div>
  );
}
