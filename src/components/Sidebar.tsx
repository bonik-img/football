import React from 'react';
import {
  Camera,
  Film,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  Radio,
  ScrollText,
  Trophy,
  X,
} from 'lucide-react';
import type { NavSection } from '../../shared/types';
import { useStudio } from '../utils/studioContext';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'cameras', label: 'Cameras', icon: Camera },
  { id: 'scoreboard', label: 'Scoreboard', icon: Trophy },
  { id: 'advertisements', label: 'Advertisements', icon: LayoutTemplate },
  { id: 'video-ads', label: 'Video Ads', icon: Film },
  { id: 'ticker', label: 'Live Ticker', icon: ScrollText },
  { id: 'scenes', label: 'Scene Manager', icon: Layers },
  { id: 'settings', label: 'Streaming Settings', icon: Radio },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { activeNav, setActiveNav, state, streamStatus } = useStudio();
  const connectedCount = state.cameras.filter((c) => c.status === 'connected').length;

  const content = (
    <div className="flex h-full flex-col bg-[#10141A] border-r border-[#222A36]">
      <div className="flex items-center justify-between px-4 h-16 border-b border-[#222A36] shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveNav('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-amber-500 to-orange-600 text-[#0B0E11] font-bold text-xs font-[var(--font-display)]">
            FL
          </span>
          <span className="font-[var(--font-display)] text-[17px] font-bold tracking-wide text-slate-100 whitespace-nowrap">
            Football Live Studio
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Studio navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveNav(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                active
                  ? 'bg-amber-500/15 text-amber-400'
                  : 'text-slate-300 hover:bg-[#181E27] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </span>
              {item.id === 'cameras' && connectedCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-emerald-400">
                  {connectedCount}
                </span>
              )}
              {item.id === 'video-ads' && state.videoAds.length > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {state.videoAds.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#222A36] text-xs text-slate-400 space-y-1.5">
        <div className="flex items-center justify-between">
          <span>Output Format</span>
          <span className="font-mono tabular-nums text-slate-200">
            {state.resolution.replace('x', '×')} · 16:9
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Performance Mode</span>
          <span className={state.lowResourceMode ? 'text-emerald-400 font-medium' : 'text-slate-300'}>
            {state.lowResourceMode ? 'Low Resource' : 'Standard'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Broadcast</span>
          <span
            className={`font-medium ${
              streamStatus.status === 'live'
                ? 'text-red-400'
                : streamStatus.status === 'connecting'
                  ? 'text-amber-400'
                  : streamStatus.status === 'error'
                    ? 'text-red-400'
                    : 'text-slate-300'
            }`}
          >
            {streamStatus.status === 'live'
              ? 'On Air'
              : streamStatus.status === 'connecting'
                ? 'Connecting'
                : streamStatus.status === 'error'
                  ? 'Error'
                  : 'Standby'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {content}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={onCloseMobile} />
          <aside className="relative w-64 max-w-[80vw] h-full z-10">{content}</aside>
        </div>
      )}
    </>
  );
};
