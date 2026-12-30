import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { formatMatchClock, parseMatchTimeInput } from '../../shared/studioLogic';
import type { LogoAnimation } from '../../shared/types';
import { BroadcastMonitor } from '../components/BroadcastMonitor';
import { MatchClockReadout } from '../components/MatchClockReadout';
import { studioApi } from '../utils/api';
import { useStudio } from '../utils/studioContext';

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const val = Number(trimmed);
  if (!Number.isInteger(val) || val <= 0 || val > 999) return null;
  return val;
}

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const val = Number(trimmed);
  if (!Number.isInteger(val) || val < 0 || val > 999) return null;
  return val;
}

export const ScoreboardView: React.FC = () => {
  const { state, patchStudio, mutateScore, mutateMatchTimer, showToast } = useStudio();
  const sb = state.scoreboard;

  const [uploading, setUploading] = useState(false);
  const logoFileRef = useRef<HTMLInputElement | null>(null);

  // Action busy locks prevent duplicate requests on rapid double-clicks
  const [scoreBusy, setScoreBusy] = useState(false);
  const [clockBusy, setClockBusy] = useState(false);

  // Manual clock input (MM:SS)
  const [timeInput, setTimeInput] = useState(() =>
    formatMatchClock(sb.clock.baseSeconds),
  );
  const [timeError, setTimeError] = useState<string | null>(null);

  // Bulk goal inputs
  const [homeBulkAdd, setHomeBulkAdd] = useState('2');
  const [homeBulkSub, setHomeBulkSub] = useState('1');
  const [awayBulkAdd, setAwayBulkAdd] = useState('2');
  const [awayBulkSub, setAwayBulkSub] = useState('1');

  // Manual exact score inputs
  const [manualHome, setManualHome] = useState(String(sb.homeScore));
  const [manualAway, setManualAway] = useState(String(sb.awayScore));
  const [scoreError, setScoreError] = useState<string | null>(null);

  // Keep manual score inputs synced when backend state changes
  useEffect(() => {
    setManualHome(String(sb.homeScore));
    setManualAway(String(sb.awayScore));
  }, [sb.homeScore, sb.awayScore]);

  const updateScoreboard = (patch: Partial<typeof state.scoreboard>) => {
    void patchStudio({ scoreboard: { ...sb, ...patch } });
  };

  const updateLogo = (patch: Partial<typeof state.logo>) => {
    void patchStudio({ logo: { ...state.logo, ...patch } });
  };

  const runScoreAction = async (
    payload: Parameters<typeof mutateScore>[0],
    successMsg?: string,
  ) => {
    if (scoreBusy) return;
    setScoreError(null);
    setScoreBusy(true);
    try {
      await mutateScore(payload);
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      const msg = (err as Error).message;
      setScoreError(msg);
      showToast(msg, 'error');
    } finally {
      setScoreBusy(false);
    }
  };

  const handleBulk = (side: 'home' | 'away', op: 'add' | 'subtract', raw: string) => {
    const amount = parsePositiveInt(raw);
    if (amount === null) {
      setScoreError('Enter a positive whole number between 1 and 999.');
      return;
    }
    const label = side === 'home' ? sb.homeShortName || 'HOME' : sb.awayShortName || 'AWAY';
    void runScoreAction(
      { op, side, amount },
      `${label} ${op === 'add' ? '+' : '-'}${amount} applied`,
    );
  };

  const handleManualScoreApply = () => {
    const h = parseNonNegativeInt(manualHome);
    const a = parseNonNegativeInt(manualAway);
    if (h === null || a === null) {
      setScoreError('Scores must be whole numbers of 0 or higher.');
      return;
    }
    void runScoreAction(
      { op: 'set', homeScore: h, awayScore: a },
      `Score set to ${h} - ${a}`,
    );
  };

  const runTimerAction = async (
    payload: Parameters<typeof mutateMatchTimer>[0],
    successMsg?: string,
  ) => {
    if (clockBusy) return;
    setTimeError(null);
    setClockBusy(true);
    try {
      await mutateMatchTimer(payload);
      if (successMsg) showToast(successMsg, 'success');
    } catch (err) {
      const msg = (err as Error).message;
      setTimeError(msg);
      showToast(msg, 'error');
    } finally {
      setClockBusy(false);
    }
  };

  const handleSetClock = (setAsInitial: boolean) => {
    const seconds = parseMatchTimeInput(timeInput);
    if (seconds === null) {
      setTimeError('Use MM:SS format (e.g., 40:47, 45:30, or 90:00).');
      return;
    }
    const formatted = formatMatchClock(seconds);
    setTimeInput(formatted);
    void runTimerAction(
      { op: 'set', timeText: formatted, setAsInitial },
      setAsInitial
        ? `Match time & initial reset set to ${formatted}`
        : `Match time updated to ${formatted}`,
    );
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const res = await studioApi.uploadLogo(file);
      showToast(`Logo uploaded: ${res.name}`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const isRunning = sb.clock.status === 'running';

  return (
    <div className="p-4 lg:p-6 max-w-[1560px] mx-auto grid grid-cols-1 xl:grid-cols-[440px_1fr] gap-6 items-start">
      <div className="xl:sticky xl:top-20 max-w-[440px] mx-auto w-full space-y-4">
        <BroadcastMonitor mode="program" label="Live Output Preview (16:9)" />

        {/* Exact Broadcast Bug Mirror Strip */}
        <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Broadcast Bug Preview</span>
            <span className={sb.enabled ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
              {sb.enabled ? 'Live on Output' : 'Hidden'}
            </span>
          </div>
          <div
            className="flex items-stretch w-full overflow-hidden border border-white/15"
            style={{
              borderRadius: `${Math.min(16, sb.borderRadius)}px`,
              opacity: sb.opacity,
            }}
          >
            <div
              className="w-[23%] flex items-center justify-center py-2.5 text-sm font-semibold"
              style={{ backgroundColor: sb.timerBgColor, color: sb.textColor }}
            >
              <MatchClockReadout />
            </div>
            <div
              className="w-[26%] relative flex items-center justify-center py-2.5 border-l border-white/15 font-[var(--font-display)] text-lg font-bold tracking-wide"
              style={{ backgroundColor: sb.bgColor, color: sb.textColor }}
            >
              <span
                className="absolute left-0 top-0 bottom-0 w-1.5"
                style={{ backgroundColor: sb.homeColor }}
              />
              {sb.homeShortName || 'HOM'}
            </div>
            <div
              className="w-[25%] flex items-center justify-center py-2.5 border-x border-white/10 font-[var(--font-display)] text-xl font-bold tabular-nums tracking-wider"
              style={{ backgroundColor: sb.scoreBgColor, color: sb.textColor }}
            >
              {sb.homeScore} - {sb.awayScore}
            </div>
            <div
              className="w-[26%] relative flex items-center justify-center py-2.5 font-[var(--font-display)] text-lg font-bold tracking-wide"
              style={{ backgroundColor: sb.bgColor, color: sb.textColor }}
            >
              {sb.awayShortName || 'AWY'}
              <span
                className="absolute right-0 top-0 bottom-0 w-1.5"
                style={{ backgroundColor: sb.awayColor }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {/* 1. MATCH CLOCK CONTROL */}
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-1" />
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-100">Match Clock Control</h2>
                <p className="text-xs text-slate-400">
                  Admin-controlled server clock — synced across tabs with zero FFmpeg restart.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-[#0B0E11] border border-[#252D3A] rounded-md px-3.5 py-1.5 shrink-0 self-start sm:self-center">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  isRunning ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <MatchClockReadout className="text-2xl font-semibold text-white tracking-wider" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clockBusy || isRunning}
              onClick={() =>
                void runTimerAction(
                  { op: sb.clock.baseSeconds > 0 ? 'resume' : 'start' },
                  sb.clock.baseSeconds > 0 ? 'Match clock resumed' : 'Match clock started',
                )
              }
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{sb.clock.baseSeconds > 0 ? 'Resume Timer' : 'Start Timer'}</span>
            </button>
            <button
              type="button"
              disabled={clockBusy || !isRunning}
              onClick={() => void runTimerAction({ op: 'pause' }, 'Match clock paused')}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold disabled:opacity-40"
            >
              <Pause className="h-3.5 w-3.5" />
              <span>Pause Timer</span>
            </button>
            <button
              type="button"
              disabled={clockBusy}
              onClick={() =>
                void runTimerAction(
                  { op: 'reset' },
                  `Match clock reset to ${formatMatchClock(sb.clock.initialSeconds)}`,
                )
              }
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-slate-200 text-xs font-semibold disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset ({formatMatchClock(sb.clock.initialSeconds)})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3 pt-1 border-t border-[#1E2530]">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400 block">Manual Time (MM:SS)</span>
              <input
                type="text"
                inputMode="text"
                placeholder="40:47"
                value={timeInput}
                onChange={(e) => {
                  setTimeInput(e.target.value);
                  setTimeError(null);
                }}
                className="w-32 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-sm text-white"
              />
            </label>
            <button
              type="button"
              disabled={clockBusy}
              onClick={() => handleSetClock(false)}
              className="px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-bold disabled:opacity-40"
            >
              Set Time
            </button>
            <button
              type="button"
              disabled={clockBusy}
              onClick={() => handleSetClock(true)}
              className="px-3.5 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-slate-200 text-xs font-semibold disabled:opacity-40"
            >
              Set as Initial
            </button>
            <div className="flex items-center gap-1.5 ml-auto text-[11px]">
              {['00:00', '45:00', '90:00'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTimeInput(preset);
                    setTimeError(null);
                  }}
                  className="px-2 py-1.5 rounded bg-[#0B0E11] border border-[#252D3A] hover:border-amber-500/50 font-mono text-slate-300"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          {timeError && <p className="text-xs text-red-400">{timeError}</p>}
        </section>

        {/* 2. INDIVIDUAL, BULK & MANUAL SCORE CONTROL */}
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-100">
                Live Score Control (Individual &amp; Bulk)
              </h2>
              <p className="text-xs text-slate-400">
                Add or subtract goals individually or in bulk, or set the exact score (minimum 0).
              </p>
            </div>
            <button
              type="button"
              onClick={() => updateScoreboard({ enabled: !sb.enabled })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 self-start sm:self-center transition-colors ${
                sb.enabled
                  ? 'bg-amber-500 text-[#0B0E11]'
                  : 'bg-[#1D2531] text-slate-300'
              }`}
            >
              {sb.enabled ? 'Scoreboard Visible' : 'Scoreboard Hidden'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Home Team Score Card */}
            <div className="bg-[#0B0E11] border border-[#1E2530] rounded-lg p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-4 w-1.5 rounded-sm shrink-0"
                    style={{ backgroundColor: sb.homeColor }}
                  />
                  <span className="text-sm font-semibold text-slate-100 truncate">
                    {sb.homeTeamName || 'Home'} ({sb.homeShortName || 'HOM'})
                  </span>
                </div>
                <span className="font-[var(--font-display)] text-3xl font-bold tabular-nums text-white">
                  {sb.homeScore}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={scoreBusy || sb.homeScore <= 0}
                  onClick={() => void runScoreAction({ op: 'subtract', side: 'home', amount: 1 })}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-slate-200 text-xs font-semibold disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                  <span>-1 Goal</span>
                </button>
                <button
                  type="button"
                  disabled={scoreBusy}
                  onClick={() => void runScoreAction({ op: 'add', side: 'home', amount: 1 })}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>+1 Goal</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#1E2530]">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label="Home bulk add goals"
                    value={homeBulkAdd}
                    onChange={(e) => setHomeBulkAdd(e.target.value)}
                    className="w-14 bg-[#12161C] border border-[#2A3342] rounded px-2 py-1.5 font-mono text-xs text-white text-center"
                  />
                  <button
                    type="button"
                    disabled={scoreBusy}
                    onClick={() => handleBulk('home', 'add', homeBulkAdd)}
                    className="flex-1 py-1.5 px-2 rounded bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40"
                  >
                    Bulk +
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label="Home bulk subtract goals"
                    value={homeBulkSub}
                    onChange={(e) => setHomeBulkSub(e.target.value)}
                    className="w-14 bg-[#12161C] border border-[#2A3342] rounded px-2 py-1.5 font-mono text-xs text-white text-center"
                  />
                  <button
                    type="button"
                    disabled={scoreBusy || sb.homeScore <= 0}
                    onClick={() => handleBulk('home', 'subtract', homeBulkSub)}
                    className="flex-1 py-1.5 px-2 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40"
                  >
                    Bulk −
                  </button>
                </div>
              </div>
            </div>

            {/* Away Team Score Card */}
            <div className="bg-[#0B0E11] border border-[#1E2530] rounded-lg p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-4 w-1.5 rounded-sm shrink-0"
                    style={{ backgroundColor: sb.awayColor }}
                  />
                  <span className="text-sm font-semibold text-slate-100 truncate">
                    {sb.awayTeamName || 'Away'} ({sb.awayShortName || 'AWY'})
                  </span>
                </div>
                <span className="font-[var(--font-display)] text-3xl font-bold tabular-nums text-white">
                  {sb.awayScore}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={scoreBusy || sb.awayScore <= 0}
                  onClick={() => void runScoreAction({ op: 'subtract', side: 'away', amount: 1 })}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-slate-200 text-xs font-semibold disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                  <span>-1 Goal</span>
                </button>
                <button
                  type="button"
                  disabled={scoreBusy}
                  onClick={() => void runScoreAction({ op: 'add', side: 'away', amount: 1 })}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>+1 Goal</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#1E2530]">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label="Away bulk add goals"
                    value={awayBulkAdd}
                    onChange={(e) => setAwayBulkAdd(e.target.value)}
                    className="w-14 bg-[#12161C] border border-[#2A3342] rounded px-2 py-1.5 font-mono text-xs text-white text-center"
                  />
                  <button
                    type="button"
                    disabled={scoreBusy}
                    onClick={() => handleBulk('away', 'add', awayBulkAdd)}
                    className="flex-1 py-1.5 px-2 rounded bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40"
                  >
                    Bulk +
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={999}
                    aria-label="Away bulk subtract goals"
                    value={awayBulkSub}
                    onChange={(e) => setAwayBulkSub(e.target.value)}
                    className="w-14 bg-[#12161C] border border-[#2A3342] rounded px-2 py-1.5 font-mono text-xs text-white text-center"
                  />
                  <button
                    type="button"
                    disabled={scoreBusy || sb.awayScore <= 0}
                    onClick={() => handleBulk('away', 'subtract', awayBulkSub)}
                    className="flex-1 py-1.5 px-2 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40"
                  >
                    Bulk −
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Manual Exact Score Set + Reset */}
          <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-[#1E2530]">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">Set {sb.homeShortName || 'Home'}</span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={manualHome}
                  onChange={(e) => {
                    setManualHome(e.target.value);
                    setScoreError(null);
                  }}
                  className="w-20 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-sm text-white text-center"
                />
              </label>
              <span className="pb-2 text-slate-500 font-bold">-</span>
              <label className="space-y-1 text-xs">
                <span className="text-slate-400 block">Set {sb.awayShortName || 'Away'}</span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={manualAway}
                  onChange={(e) => {
                    setManualAway(e.target.value);
                    setScoreError(null);
                  }}
                  className="w-20 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-sm text-white text-center"
                />
              </label>
              <button
                type="button"
                disabled={scoreBusy}
                onClick={handleManualScoreApply}
                className="px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-bold disabled:opacity-40"
              >
                Apply Score
              </button>
            </div>

            <button
              type="button"
              disabled={scoreBusy}
              onClick={() => void runScoreAction({ op: 'reset' }, 'Score reset to 0 - 0')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#1D2531] hover:bg-red-500/20 hover:text-red-300 text-slate-200 text-xs font-semibold disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Score (0 - 0)</span>
            </button>
          </div>
          {scoreError && <p className="text-xs text-red-400">{scoreError}</p>}
        </section>

        {/* 3. TEAM MANAGEMENT */}
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Team Management</h2>
            <p className="text-xs text-slate-400">
              Updates team names, short codes, and indicator colors live on air immediately.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Home Team Name</span>
              <input
                type="text"
                maxLength={32}
                value={sb.homeTeamName}
                onChange={(e) => updateScoreboard({ homeTeamName: e.target.value })}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Home Short Name</span>
              <input
                type="text"
                maxLength={6}
                value={sb.homeShortName}
                onChange={(e) =>
                  updateScoreboard({ homeShortName: e.target.value.toUpperCase() })
                }
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono uppercase text-slate-100"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Home Team Color</span>
              <input
                type="color"
                value={sb.homeColor}
                onChange={(e) => updateScoreboard({ homeColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Away Team Name</span>
              <input
                type="text"
                maxLength={32}
                value={sb.awayTeamName}
                onChange={(e) => updateScoreboard({ awayTeamName: e.target.value })}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Away Short Name</span>
              <input
                type="text"
                maxLength={6}
                value={sb.awayShortName}
                onChange={(e) =>
                  updateScoreboard({ awayShortName: e.target.value.toUpperCase() })
                }
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono uppercase text-slate-100"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Away Team Color</span>
              <input
                type="color"
                value={sb.awayColor}
                onChange={(e) => updateScoreboard({ awayColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
          </div>
        </section>

        {/* 4. SCOREBOARD STYLING, SIZE & POSITION */}
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Scoreboard Design &amp; Position
            </h2>
            <p className="text-xs text-slate-400">
              Customize colors, font sizes, dimensions, and placement for 16:9 live output.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Team Bar BG</span>
              <input
                type="color"
                value={sb.bgColor}
                onChange={(e) => updateScoreboard({ bgColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Score Box BG</span>
              <input
                type="color"
                value={sb.scoreBgColor}
                onChange={(e) => updateScoreboard({ scoreBgColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Timer Box BG</span>
              <input
                type="color"
                value={sb.timerBgColor}
                onChange={(e) => updateScoreboard({ timerBgColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Text Color</span>
              <input
                type="color"
                value={sb.textColor}
                onChange={(e) => updateScoreboard({ textColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Team Font Size</span>
                <span className="font-mono text-amber-400">{sb.fontSize}px</span>
              </span>
              <input
                type="range"
                min={18}
                max={48}
                value={sb.fontSize}
                onChange={(e) => updateScoreboard({ fontSize: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Score Font Size</span>
                <span className="font-mono text-amber-400">{sb.scoreSize}px</span>
              </span>
              <input
                type="range"
                min={20}
                max={54}
                value={sb.scoreSize}
                onChange={(e) => updateScoreboard({ scoreSize: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Width</span>
                <span className="font-mono text-amber-400">{sb.width}px</span>
              </span>
              <input
                type="range"
                min={320}
                max={760}
                value={sb.width}
                onChange={(e) => updateScoreboard({ width: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Height</span>
                <span className="font-mono text-amber-400">{sb.height}px</span>
              </span>
              <input
                type="range"
                min={42}
                max={110}
                value={sb.height}
                onChange={(e) => updateScoreboard({ height: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Position X</span>
                <span className="font-mono text-amber-400">{sb.x}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={72}
                value={sb.x}
                onChange={(e) => updateScoreboard({ x: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Position Y</span>
                <span className="font-mono text-amber-400">{sb.y}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={86}
                value={sb.y}
                onChange={(e) => updateScoreboard({ y: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs lg:col-span-3">
              <span className="flex justify-between text-slate-400">
                <span>Corner Radius / Opacity</span>
                <span className="font-mono text-amber-400">
                  {sb.borderRadius}px · {Math.round(sb.opacity * 100)}%
                </span>
              </span>
              <div className="flex gap-4 mt-2">
                <input
                  type="range"
                  min={0}
                  max={28}
                  value={sb.borderRadius}
                  onChange={(e) => updateScoreboard({ borderRadius: Number(e.target.value) })}
                  className="w-1/2 studio-slider"
                />
                <input
                  type="range"
                  min={0.25}
                  max={1}
                  step={0.02}
                  value={sb.opacity}
                  onChange={(e) => updateScoreboard({ opacity: Number(e.target.value) })}
                  className="w-1/2 studio-slider"
                />
              </div>
            </label>
          </div>
        </section>

        {/* 5. Custom Page Logo (RIGHT SIDE) */}
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Page / Custom Logo (Right Side)
              </h2>
              <p className="text-xs text-slate-400">
                Supports transparent PNG, JPG, and WEBP logos placed on the right side of the broadcast frame.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={logoFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadLogo(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => logoFileRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1D2531] hover:bg-[#273242] text-xs font-medium text-slate-100"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? 'Uploading...' : 'Upload PNG Logo'}</span>
              </button>
              <button
                type="button"
                onClick={() => updateLogo({ enabled: !state.logo.enabled })}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                  state.logo.enabled
                    ? 'bg-amber-500 text-[#0B0E11]'
                    : 'bg-[#1D2531] text-slate-300'
                }`}
              >
                {state.logo.enabled ? 'Visible' : 'Hidden'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Position X</span>
                <span className="font-mono text-amber-400">{state.logo.x}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={92}
                value={state.logo.x}
                onChange={(e) => updateLogo({ x: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Position Y</span>
                <span className="font-mono text-amber-400">{state.logo.y}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={85}
                value={state.logo.y}
                onChange={(e) => updateLogo({ y: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Logo Size</span>
                <span className="font-mono text-amber-400">{state.logo.width}px</span>
              </span>
              <input
                type="range"
                min={60}
                max={340}
                value={state.logo.width}
                onChange={(e) =>
                  updateLogo({
                    width: Number(e.target.value),
                    height: Number(e.target.value),
                  })
                }
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Opacity</span>
                <span className="font-mono text-amber-400">
                  {Math.round(state.logo.opacity * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.02}
                value={state.logo.opacity}
                onChange={(e) => updateLogo({ opacity: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Logo Animation</span>
              <select
                value={state.logo.animation}
                onChange={(e) => updateLogo({ animation: e.target.value as LogoAnimation })}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
              >
                <option value="none">None</option>
                <option value="fade">Gentle Fade</option>
                <option value="pulse">Subtle Pulse</option>
                <option value="float">Smooth Float</option>
              </select>
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Logo Background</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateLogo({ bgColor: 'transparent' })}
                  className={`px-2.5 py-2 rounded-md text-xs border ${
                    state.logo.bgColor === 'transparent'
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-[#2A3342] text-slate-300'
                  }`}
                >
                  Transparent
                </button>
                <input
                  type="color"
                  value={state.logo.bgColor === 'transparent' ? '#12161C' : state.logo.bgColor}
                  onChange={(e) => updateLogo({ bgColor: e.target.value })}
                  className="h-9 flex-1 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
                />
              </div>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
