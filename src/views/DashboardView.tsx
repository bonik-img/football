import React from 'react';
import {
  ArrowRight,
  Camera,
  Cpu,
  Gauge,
  HardDrive,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  Minus,
  RotateCcw,
  Volume2,
  VolumeX,
  Square,
  AlertTriangle,
} from 'lucide-react';
import { formatDuration } from '../../shared/studioLogic';
import type { TransitionType } from '../../shared/types';
import { BroadcastMonitor } from '../components/BroadcastMonitor';
import { MatchClockReadout } from '../components/MatchClockReadout';
import { useStudio } from '../utils/studioContext';

export const DashboardView: React.FC = () => {
  const {
    state,
    metrics,
    streamStatus,
    audioLevel,
    setActiveNav,
    patchStudio,
    mutateScore,
    mutateMatchTimer,
    showToast,
    takePreviewToProgram,
    switchScene,
    setAdMode,
    toggleLowResourceMode,
    togglePreviewPaused,
    stopVideoAd,
  } = useStudio();

  const [scoreBusy, setScoreBusy] = React.useState(false);
  const [clockBusy, setClockBusy] = React.useState(false);

  const previewCam = state.cameras.find((c) => c.id === state.previewCameraId);
  const programCam = state.cameras.find((c) => c.id === state.programCameraId);

  const adjustScore = async (side: 'home' | 'away', delta: number) => {
    if (scoreBusy) return;
    setScoreBusy(true);
    try {
      await mutateScore({
        op: delta > 0 ? 'add' : 'subtract',
        side,
        amount: Math.abs(delta),
      });
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setScoreBusy(false);
    }
  };

  const handleTimerOp = async (op: 'start' | 'pause' | 'resume' | 'reset') => {
    if (clockBusy) return;
    setClockBusy(true);
    try {
      await mutateMatchTimer({ op });
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setClockBusy(false);
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Real System Warnings Banner */}
      {metrics && metrics.warnings.length > 0 && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
          <div className="space-y-0.5">
            {metrics.warnings.map((w, i) => (
              <p key={i}>{w}</p>
            ))}
          </div>
        </div>
      )}

      {/* Main 16:9 Broadcast Control Desk */}
      <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_310px] gap-5 items-start">
        <div className="space-y-4 min-w-0">
          {/* Dual 16:9 Monitors Side-by-Side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <BroadcastMonitor
              mode="preview"
              label={`Preview${previewCam ? ` · ${previewCam.name}` : ''}`}
            />
            <BroadcastMonitor
              mode="program"
              label={`Program${programCam ? ` · ${programCam.name}` : ''}`}
            />
          </div>

          {/* Horizontal Transition, TAKE, Ad Display & Preview Power Bar */}
          <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void takePreviewToProgram()}
                className="flex items-center gap-2 py-2.5 px-5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] font-[var(--font-display)] text-lg font-bold tracking-wider uppercase transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              >
                <span>Take</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-1 bg-[#0B0E11] p-1 rounded-md border border-[#222A36]">
                {(['cut', 'fade', 'smooth'] as TransitionType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => void patchStudio({ transitionType: t })}
                    className={`py-1.5 px-2.5 text-xs font-medium rounded capitalize whitespace-nowrap transition-colors ${
                      state.transitionType === t
                        ? 'bg-[#1F2733] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-[#0B0E11] p-1 rounded-md border border-[#222A36]">
                <button
                  type="button"
                  onClick={() => void setAdMode('hidden')}
                  className={`py-1.5 px-2.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    state.adMode === 'hidden'
                      ? 'bg-[#1F2733] text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Hide Ads
                </button>
                <button
                  type="button"
                  onClick={() => void setAdMode('l-shape')}
                  className={`py-1.5 px-2.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    state.adMode === 'l-shape'
                      ? 'bg-[#1F2733] text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  L-Shape Ad
                </button>
                <button
                  type="button"
                  onClick={() => void setAdMode('full-screen')}
                  className={`py-1.5 px-2.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    state.adMode === 'full-screen'
                      ? 'bg-[#1F2733] text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Full-Screen Ad
                </button>
              </div>

              <button
                type="button"
                onClick={() => void togglePreviewPaused()}
                className={`flex items-center gap-1.5 py-2 px-3 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                  state.previewPaused
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                    : 'bg-[#0B0E11] border-[#222A36] text-slate-300 hover:text-white'
                }`}
              >
                {state.previewPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Resume Preview</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause Preview</span>
                  </>
                )}
              </button>

              {state.videoPlayback.status !== 'stopped' && (
                <button
                  type="button"
                  onClick={() => void stopVideoAd()}
                  className="flex items-center gap-1.5 py-2 px-3 rounded-md bg-red-600/90 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop Video Ad</span>
                </button>
              )}
            </div>
          </div>

          {/* 6 Dedicated Camera Slots (/cam1 - /cam6) */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <h2 className="font-[var(--font-display)] text-lg font-semibold tracking-wide text-slate-100">
                Camera Inputs (/cam1 – /cam6)
              </h2>
              <button
                type="button"
                onClick={() => setActiveNav('cameras')}
                className="text-xs font-medium text-amber-400 hover:text-amber-300 flex items-center gap-1.5"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Manage QR &amp; Links</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {state.cameras.map((cam) => {
                const isPreview = state.previewCameraId === cam.id;
                const isProgram = state.programCameraId === cam.id;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => void patchStudio({ previewCameraId: cam.id })}
                    className={`text-left bg-[#12161C] rounded-lg p-3 border transition-colors ${
                      isProgram
                        ? 'border-red-500/70'
                        : isPreview
                          ? 'border-amber-500/70'
                          : 'border-[#222A36] hover:border-[#344052]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-mono text-amber-400">{cam.route}</span>
                      <span
                        className={`text-[10px] font-semibold uppercase ${
                          isProgram
                            ? 'text-red-400'
                            : isPreview
                              ? 'text-amber-400'
                              : cam.status === 'connected'
                                ? 'text-emerald-400'
                                : 'text-slate-500'
                        }`}
                      >
                        {isProgram ? 'PGM' : isPreview ? 'PVW' : cam.status === 'connected' ? 'LIVE' : 'IDLE'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-100 truncate">{cam.name}</p>
                    <p className="text-[10px] font-mono tabular-nums text-slate-400 mt-1">
                      {cam.quality.resolution} · {cam.quality.fps}fps
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT PRODUCTION CONTROLS COLUMN */}
        <div className="space-y-4">
          {/* Quick Scoreboard & Match Clock Control */}
          <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Quick Score &amp; Clock</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveNav('scoreboard')}
                  className="text-xs text-amber-400 hover:underline"
                >
                  Advanced
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void patchStudio({
                      scoreboard: { ...state.scoreboard, enabled: !state.scoreboard.enabled },
                    })
                  }
                  className={`text-xs font-medium px-2 py-0.5 rounded transition-colors ${
                    state.scoreboard.enabled
                      ? 'bg-amber-500/20 text-amber-400'
                      : 'bg-[#1B222C] text-slate-400'
                  }`}
                >
                  {state.scoreboard.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Isolated Match Clock Strip */}
            <div className="flex items-center justify-between gap-2 bg-[#0B0E11] border border-[#1E2530] rounded-md px-3 py-2">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    state.scoreboard.clock.status === 'running'
                      ? 'bg-emerald-400'
                      : 'bg-slate-500'
                  }`}
                />
                <MatchClockReadout className="text-lg font-semibold text-white tracking-wider" />
              </div>
              <div className="flex items-center gap-1.5">
                {state.scoreboard.clock.status === 'running' ? (
                  <button
                    type="button"
                    disabled={clockBusy}
                    aria-label="Pause match timer"
                    onClick={() => void handleTimerOp('pause')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-medium disabled:opacity-50"
                  >
                    <Pause className="h-3 w-3" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={clockBusy}
                    aria-label="Start or resume match timer"
                    onClick={() => void handleTimerOp('resume')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 text-xs font-medium disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    <span>{state.scoreboard.clock.baseSeconds > 0 ? 'Resume' : 'Start'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={clockBusy}
                  aria-label="Reset match timer"
                  onClick={() => void handleTimerOp('reset')}
                  className="p-1.5 rounded bg-[#181E27] hover:bg-[#232B38] text-slate-300 disabled:opacity-50"
                  title="Reset timer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Teams + Individual +1 / -1 */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-[#0B0E11] border border-[#1E2530] rounded-md p-2.5 space-y-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-1 rounded-sm shrink-0"
                    style={{ backgroundColor: state.scoreboard.homeColor }}
                  />
                  <span className="text-xs font-semibold text-slate-200 truncate">
                    {state.scoreboard.homeShortName || 'HOM'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    disabled={scoreBusy || state.scoreboard.homeScore <= 0}
                    aria-label="Decrease home score"
                    onClick={() => void adjustScore('home', -1)}
                    className="p-1.5 rounded bg-[#181E27] hover:bg-[#232B38] text-slate-200 disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-[var(--font-display)] text-2xl font-bold tabular-nums text-white">
                    {state.scoreboard.homeScore}
                  </span>
                  <button
                    type="button"
                    disabled={scoreBusy}
                    aria-label="Increase home score"
                    onClick={() => void adjustScore('home', 1)}
                    className="p-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="bg-[#0B0E11] border border-[#1E2530] rounded-md p-2.5 space-y-2">
                <div className="flex items-center justify-end gap-1.5">
                  <span className="text-xs font-semibold text-slate-200 truncate">
                    {state.scoreboard.awayShortName || 'AWY'}
                  </span>
                  <span
                    className="h-3 w-1 rounded-sm shrink-0"
                    style={{ backgroundColor: state.scoreboard.awayColor }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    disabled={scoreBusy || state.scoreboard.awayScore <= 0}
                    aria-label="Decrease away score"
                    onClick={() => void adjustScore('away', -1)}
                    className="p-1.5 rounded bg-[#181E27] hover:bg-[#232B38] text-slate-200 disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-[var(--font-display)] text-2xl font-bold tabular-nums text-white">
                    {state.scoreboard.awayScore}
                  </span>
                  <button
                    type="button"
                    disabled={scoreBusy}
                    aria-label="Increase away score"
                    onClick={() => void adjustScore('away', 1)}
                    className="p-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Scene Switcher */}
          <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Scenes</h2>
              <button
                type="button"
                onClick={() => setActiveNav('scenes')}
                className="text-xs text-amber-400 hover:underline"
              >
                Manage
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {state.scenes.map((sc) => {
                const active = state.programSceneId === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => void switchScene(sc.id, 'program')}
                    className={`px-3 py-2 rounded-md border text-left text-xs font-medium transition-colors whitespace-nowrap truncate ${
                      active
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                        : 'bg-[#0B0E11] border-[#222A36] text-slate-300 hover:border-[#344052]'
                    }`}
                  >
                    {sc.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Master Audio + Low Resource Control */}
          <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Master Audio</h2>
              <button
                type="button"
                aria-label={state.streamSettings.audio.masterMuted ? 'Unmute master audio' : 'Mute master audio'}
                onClick={() =>
                  void patchStudio({
                    streamSettings: {
                      ...state.streamSettings,
                      audio: {
                        ...state.streamSettings.audio,
                        masterMuted: !state.streamSettings.audio.masterMuted,
                      },
                    },
                  })
                }
                className={`p-1.5 rounded ${
                  state.streamSettings.audio.masterMuted
                    ? 'bg-red-500/20 text-red-400'
                    : 'bg-[#181E27] text-slate-300 hover:text-white'
                }`}
              >
                {state.streamSettings.audio.masterMuted ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
            </div>
            <div className="h-2.5 w-full bg-[#0B0E11] rounded-full overflow-hidden">
              <div
                className="h-full transition-all duration-150 rounded-full"
                style={{
                  width: `${state.streamSettings.audio.masterMuted ? 0 : audioLevel}%`,
                  background:
                    audioLevel > 85
                      ? '#ef4444'
                      : audioLevel > 65
                        ? '#f59e0b'
                        : '#22c55e',
                }}
              />
            </div>

            <div className="pt-2 border-t border-[#222A36] space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <span>Live Ticker</span>
                <button
                  type="button"
                  onClick={() =>
                    void patchStudio({
                      ticker: { ...state.ticker, enabled: !state.ticker.enabled },
                    })
                  }
                  className={state.ticker.enabled ? 'text-amber-400 font-medium' : 'text-slate-400'}
                >
                  {state.ticker.enabled ? 'ON · Hide' : 'OFF · Show'}
                </button>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Gauge className="h-3.5 w-3.5" />
                  <span>Low Resource Mode</span>
                </span>
                <button
                  type="button"
                  onClick={() => void toggleLowResourceMode()}
                  className={state.lowResourceMode ? 'text-emerald-400 font-medium' : 'text-slate-400'}
                >
                  {state.lowResourceMode ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Real System Status & Performance Monitor (with honest GPU telemetry) */}
      <section className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-px bg-[#222A36] border border-[#222A36] rounded-lg overflow-hidden">
        <div className="bg-[#12161C] p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Cpu className="h-3.5 w-3.5" />
            <span>CPU Usage</span>
          </div>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-100">
            {metrics ? `${metrics.cpuUsagePct.toFixed(1)}%` : '—'}
          </p>
        </div>

        <div className="bg-[#12161C] p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <HardDrive className="h-3.5 w-3.5" />
            <span>RAM Usage</span>
          </div>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-100">
            {metrics ? `${metrics.ramUsagePct.toFixed(0)}%` : '—'}
          </p>
        </div>

        <div
          className="bg-[#12161C] p-3.5 space-y-1"
          title={
            metrics?.gpuName
              ? `GPU: ${metrics.gpuName}`
              : 'No supported GPU telemetry probe (nvidia-smi) detected on this machine'
          }
        >
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <MonitorPlay className="h-3.5 w-3.5" />
            <span>GPU Usage</span>
          </div>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-100">
            {metrics && metrics.gpuUsagePct !== null
              ? `${metrics.gpuUsagePct.toFixed(0)}%`
              : 'N/A'}
          </p>
        </div>

        <div className="bg-[#12161C] p-3.5 space-y-1">
          <span className="block text-[11px] text-slate-400">Active Cameras</span>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-100">
            {metrics ? `${metrics.connectedPhones} / 6` : '0 / 6'}
          </p>
        </div>

        <div className="bg-[#12161C] p-3.5 space-y-1">
          <span className="block text-[11px] text-slate-400">Encoder Status</span>
          <p className="text-sm font-semibold text-slate-100 truncate">
            {metrics?.encodingStatus || 'Standby'}
          </p>
        </div>

        <div className="bg-[#12161C] p-3.5 space-y-1">
          <span className="block text-[11px] text-slate-400">FPS / Bitrate</span>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-100">
            {streamStatus.status === 'live'
              ? `${streamStatus.fps.toFixed(1)} · ${Math.round(streamStatus.bitrateKbps)} kbps`
              : '0 · 0 kbps'}
          </p>
        </div>

        <div className="bg-[#12161C] p-3.5 space-y-1">
          <span className="block text-[11px] text-slate-400">Dropped / Time</span>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-100">
            {streamStatus.droppedFrames} · {formatDuration(streamStatus.durationSec)}
          </p>
        </div>
      </section>
    </div>
  );
};
