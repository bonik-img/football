import React from 'react';
import { Menu, Square, Play, Gauge } from 'lucide-react';
import type { OutputResolutionId } from '../../shared/types';
import { formatDuration } from '../../shared/studioLogic';
import { useStudio } from '../utils/studioContext';

const SECTION_TITLES: Record<string, string> = {
  dashboard: 'Broadcast Control Room',
  cameras: 'Camera Slots (/cam1–/cam6)',
  scoreboard: 'Scoreboard & Page Logo',
  advertisements: 'L-Shape Advertisements (16:9)',
  'video-ads': 'Video Advertisements',
  ticker: 'Live Scrolling Ticker',
  scenes: 'Scene Manager',
  settings: 'Streaming Settings',
};

export const TopStatusBar: React.FC<{ onOpenMobileMenu: () => void }> = ({
  onOpenMobileMenu,
}) => {
  const {
    activeNav,
    state,
    streamStatus,
    connectedSocket,
    patchStudio,
    toggleLowResourceMode,
    startLiveBroadcast,
    stopLiveBroadcast,
  } = useStudio();

  const isLive = streamStatus.status === 'live';
  const isConnecting = streamStatus.status === 'connecting';

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#0E1217]/95 backdrop-blur border-b border-[#222A36] px-4 lg:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 text-slate-300 hover:text-white hover:bg-[#181E27] rounded-md"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="font-[var(--font-display)] text-xl lg:text-2xl font-semibold tracking-wide text-slate-100 truncate">
          {SECTION_TITLES[activeNav] || 'Football Live Studio'}
        </h1>
      </div>

      <div className="flex items-center gap-2.5 lg:gap-4 shrink-0">
        {/* Clean unboxed live metadata */}
        <div className="hidden xl:flex items-center gap-2 text-xs text-slate-400">
          <span
            className={`font-medium ${
              isLive
                ? 'text-red-400'
                : isConnecting
                  ? 'text-amber-400'
                  : 'text-slate-300'
            }`}
          >
            {isLive
              ? `LIVE · ${formatDuration(streamStatus.durationSec)}`
              : isConnecting
                ? 'Connecting'
                : streamStatus.status === 'error'
                  ? 'Stream Error'
                  : 'Offline'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            {state.resolution.replace('x', '×')} · 16:9
          </span>
          <span aria-hidden="true">·</span>
          <span className={connectedSocket ? 'text-emerald-400' : 'text-amber-400'}>
            {connectedSocket ? 'Synced' : 'Reconnecting'}
          </span>
        </div>

        {/* Low Resource Mode Toggle */}
        <button
          type="button"
          onClick={() => void toggleLowResourceMode()}
          aria-pressed={state.lowResourceMode}
          title="Reduces preview quality/FPS and polling without changing your live output resolution or FPS"
          className={`hidden sm:flex items-center gap-1.5 px-2.5 py-2 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
            state.lowResourceMode
              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
              : 'bg-[#181E27] border-[#2A3342] text-slate-300 hover:text-white'
          }`}
        >
          <Gauge className="h-3.5 w-3.5" />
          <span>{state.lowResourceMode ? 'Low Res: ON' : 'Low Res'}</span>
        </button>

        {/* 16:9 Resolution Switcher */}
        <select
          aria-label="Output resolution"
          value={state.resolution}
          onChange={(e) => {
            const next = e.target.value as OutputResolutionId;
            void patchStudio({
              resolution: next,
              streamSettings: { ...state.streamSettings, resolution: next },
            });
          }}
          className="hidden sm:block bg-[#181E27] border border-[#2A3342] text-slate-200 text-xs font-mono rounded-md px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500"
        >
          <option value="1920x1080">1920×1080</option>
          <option value="1280x720">1280×720</option>
        </select>

        {/* Single primary broadcast CTA */}
        {isLive || isConnecting ? (
          <button
            type="button"
            onClick={() => void stopLiveBroadcast()}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            <span>Stop Live</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startLiveBroadcast()}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Start Live</span>
          </button>
        )}
      </div>
    </header>
  );
};
