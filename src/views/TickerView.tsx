import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BroadcastMonitor } from '../components/BroadcastMonitor';
import { useStudio } from '../utils/studioContext';

export const TickerView: React.FC = () => {
  const { state, patchStudio } = useStudio();
  const [draftMsg, setDraftMsg] = useState('');

  const updateTicker = (patch: Partial<typeof state.ticker>) => {
    void patchStudio({ ticker: { ...state.ticker, ...patch } });
  };

  const addMessage = () => {
    const trimmed = draftMsg.trim();
    if (!trimmed) return;
    updateTicker({ messages: [...state.ticker.messages, trimmed] });
    setDraftMsg('');
  };

  const updateMessage = (idx: number, text: string) => {
    const next = [...state.ticker.messages];
    next[idx] = text;
    updateTicker({ messages: next });
  };

  const removeMessage = (idx: number) => {
    updateTicker({ messages: state.ticker.messages.filter((_, i) => i !== idx) });
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1550px] mx-auto grid grid-cols-1 xl:grid-cols-[440px_1fr] gap-6 items-start">
      <div className="xl:sticky xl:top-20 max-w-[440px] mx-auto w-full">
        <BroadcastMonitor mode="program" label="Live Output Preview (16:9)" />
      </div>

      <div className="space-y-6">
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Live Scrolling Ticker
              </h2>
              <p className="text-xs text-slate-400">
                Edit messages and speed live during broadcast. Turning off removes it from the final output immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={() => updateTicker({ enabled: !state.ticker.enabled })}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors ${
                state.ticker.enabled
                  ? 'bg-amber-500 text-[#0B0E11]'
                  : 'bg-[#1D2531] text-slate-300'
              }`}
            >
              {state.ticker.enabled ? 'Ticker ON' : 'Ticker OFF'}
            </button>
          </div>

          {/* Messages List */}
          <div className="space-y-2.5">
            <span className="block text-xs font-medium text-slate-300">
              Ticker Messages ({state.ticker.messages.length})
            </span>
            {state.ticker.messages.map((msg, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  type="text"
                  value={msg}
                  aria-label={`Ticker message ${idx + 1}`}
                  onChange={(e) => updateMessage(idx, e.target.value)}
                  className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100"
                />
                <button
                  type="button"
                  aria-label={`Remove ticker message ${idx + 1}`}
                  onClick={() => removeMessage(idx)}
                  className="p-2 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}

            <div className="flex gap-2 pt-2">
              <input
                type="text"
                value={draftMsg}
                onChange={(e) => setDraftMsg(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addMessage()}
                placeholder="Add new scrolling message..."
                className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={addMessage}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-xs font-medium text-slate-100 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Message</span>
              </button>
            </div>
          </div>

          {/* Styling & Speed Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-[#222A36]">
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Text Color</span>
              <input
                type="color"
                value={state.ticker.textColor}
                onChange={(e) => updateTicker({ textColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Background Color</span>
              <input
                type="color"
                value={state.ticker.bgColor}
                onChange={(e) => updateTicker({ bgColor: e.target.value })}
                className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Font Family</span>
              <select
                value={state.ticker.fontFamily}
                onChange={(e) => updateTicker({ fontFamily: e.target.value })}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
              >
                <option value="DM Sans">DM Sans</option>
                <option value="Barlow Condensed">Barlow Condensed</option>
                <option value="Arial">Arial</option>
                <option value="Georgia">Georgia</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Font Size</span>
                <span className="font-mono text-amber-400">{state.ticker.fontSize}px</span>
              </span>
              <input
                type="range"
                min={20}
                max={60}
                value={state.ticker.fontSize}
                onChange={(e) => updateTicker({ fontSize: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Scrolling Speed</span>
                <span className="font-mono text-amber-400">{state.ticker.speed} px/s</span>
              </span>
              <input
                type="range"
                min={30}
                max={340}
                value={state.ticker.speed}
                onChange={(e) => updateTicker({ speed: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="flex justify-between text-slate-400">
                <span>Vertical Padding</span>
                <span className="font-mono text-amber-400">{state.ticker.paddingY}px</span>
              </span>
              <input
                type="range"
                min={6}
                max={40}
                value={state.ticker.paddingY}
                onChange={(e) => updateTicker({ paddingY: Number(e.target.value) })}
                className="w-full studio-slider mt-2"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Position</span>
              <select
                value={state.ticker.position}
                onChange={(e) =>
                  updateTicker({ position: e.target.value as 'bottom' | 'above-ad' | 'top' })
                }
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
              >
                <option value="bottom">Bottom Edge</option>
                <option value="above-ad">Above Bottom Ad</option>
                <option value="top">Top Edge</option>
              </select>
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="text-slate-400 block">Direction</span>
              <div className="grid grid-cols-2 gap-1 bg-[#0B0E11] p-1 rounded-md">
                {(['left', 'right'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => updateTicker({ direction: dir })}
                    className={`py-1.5 rounded text-xs font-medium capitalize ${
                      state.ticker.direction === dir
                        ? 'bg-amber-500 text-[#0B0E11]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
