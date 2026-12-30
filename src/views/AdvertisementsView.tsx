import React, { useRef, useState } from 'react';
import { Upload, Plus, Trash2, Maximize2, LayoutTemplate, EyeOff } from 'lucide-react';
import type { AdPlacement, LShapeLayout } from '../../shared/types';
import { clampAdPlacement } from '../../shared/studioLogic';
import { studioApi } from '../utils/api';
import { useStudio } from '../utils/studioContext';

type SlotKey = 'leftAd' | 'bottomAd' | 'fullScreenAd';

export const AdvertisementsView: React.FC = () => {
  const { state, patchStudio, setAdMode, showToast } = useStudio();
  const [selectedSlot, setSelectedSlot] = useState<SlotKey>('leftAd');
  const [newLayoutName, setNewLayoutName] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<SlotKey | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    slot: SlotKey;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const activeLayout: LShapeLayout =
    state.layouts.find((l) => l.id === state.activeLayoutId) || state.layouts[0];

  const activePlacement = activeLayout[selectedSlot];

  const updateActiveLayout = (updater: (l: LShapeLayout) => LShapeLayout) => {
    const nextLayouts = state.layouts.map((l) =>
      l.id === activeLayout.id ? updater(l) : l,
    );
    void patchStudio({ layouts: nextLayouts });
  };

  const updatePlacement = (slot: SlotKey, patch: Partial<AdPlacement>) => {
    updateActiveLayout((l) => ({
      ...l,
      [slot]: clampAdPlacement({ ...l[slot], ...patch }),
    }));
  };

  const handleUploadAd = async (slot: SlotKey, file: File | undefined) => {
    if (!file) return;
    setUploadingSlot(slot);
    try {
      const res = await studioApi.uploadAdImage(file);
      updatePlacement(slot, { imageUrl: res.url, name: res.name, visible: true });
      showToast(`Uploaded "${res.name}"`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSaveNewLayout = async () => {
    const name = newLayoutName.trim();
    if (!name) {
      showToast('Enter a layout name', 'error');
      return;
    }
    const id = `layout-${Date.now()}`;
    const cloned: LShapeLayout = {
      ...JSON.parse(JSON.stringify(activeLayout)),
      id,
      name,
      isDefault: false,
    };
    await patchStudio({
      layouts: [...state.layouts, cloned],
      activeLayoutId: id,
    });
    setNewLayoutName('');
    showToast(`Saved L-Shape layout "${name}"`, 'success');
  };

  const handleDeleteLayout = async (id: string) => {
    const target = state.layouts.find((l) => l.id === id);
    if (!target || target.isDefault) return;
    const next = state.layouts.filter((l) => l.id !== id);
    await patchStudio({
      layouts: next,
      activeLayoutId: next[0]?.id || 'layout-main',
    });
    showToast(`Deleted "${target.name}"`, 'info');
  };

  // Smooth Mouse Drag & Drop inside the 16:9 L-Shape designer stage
  const startDrag = (slot: SlotKey, e: React.PointerEvent) => {
    e.preventDefault();
    setSelectedSlot(slot);
    dragRef.current = {
      slot,
      startX: e.clientX,
      startY: e.clientY,
      origX: activeLayout[slot].x,
      origY: activeLayout[slot].y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const box = canvasBoxRef.current;
    if (!d || !box) return;
    const rect = box.getBoundingClientRect();
    const dxPct = ((e.clientX - d.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - d.startY) / rect.height) * 100;
    updatePlacement(d.slot, {
      x: Math.round((d.origX + dxPct) * 2) / 2,
      y: Math.round((d.origY + dyPct) * 2) / 2,
    });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1500px] mx-auto space-y-6">
      {/* Mode Switch Bar (Smooth L-Shape <-> Full-Screen Transitions) */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#12161C] border border-[#222A36] rounded-lg p-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100">
            Live Advertisement Mode
          </h2>
          <p className="text-xs text-slate-400">
            Smooth animated morph between Hidden, L-Shape, and Full-Screen Advertisement directly on the live output.
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-[#0B0E11] p-1 rounded-md">
          <button
            type="button"
            onClick={() => void setAdMode('hidden')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded transition-colors ${
              state.adMode === 'hidden'
                ? 'bg-[#202836] text-amber-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>Hidden</span>
          </button>
          <button
            type="button"
            onClick={() => void setAdMode('l-shape')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded transition-colors ${
              state.adMode === 'l-shape'
                ? 'bg-amber-500 text-[#0B0E11]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutTemplate className="h-3.5 w-3.5" />
            <span>L-Shape</span>
          </button>
          <button
            type="button"
            onClick={() => void setAdMode('full-screen')}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded transition-colors ${
              state.adMode === 'full-screen'
                ? 'bg-orange-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Full-Screen</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,520px)_1fr] gap-6 items-start">
        {/* Interactive 16:9 Drag & Drop Stage */}
        <div className="space-y-3 w-full">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Drag ads to reposition (16:9 Landscape)</span>
            <span className="font-mono">{state.resolution.replace('x', '×')}</span>
          </div>
          <div
            ref={canvasBoxRef}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="relative w-full aspect-video bg-[#07090C] rounded-lg border border-[#2A3342] overflow-hidden select-none"
          >
            <img
              src={state.fallbackImageUrl}
              alt="Stadium canvas backdrop"
              className="w-full h-full object-cover opacity-55 pointer-events-none"
            />
            {(['leftAd', 'bottomAd'] as SlotKey[]).map((slot) => {
              const p = activeLayout[slot];
              if (!p.visible) return null;
              const isSelected = selectedSlot === slot;
              return (
                <div
                  key={slot}
                  role="button"
                  tabIndex={0}
                  aria-label={`Drag ${p.name}`}
                  onPointerDown={(e) => startDrag(slot, e)}
                  style={{
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    width: `${p.width}%`,
                    height: `${p.height}%`,
                    opacity: p.opacity,
                    borderWidth: `${Math.max(1, p.borderWidth * 0.5)}px`,
                    borderColor: isSelected ? '#F59E0B' : p.borderColor,
                    borderRadius: `${p.borderRadius * 0.4}px`,
                  }}
                  className={`absolute overflow-hidden cursor-move border border-solid transition-shadow ${
                    isSelected ? 'ring-2 ring-amber-400/70 z-20' : 'z-10'
                  }`}
                >
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    draggable={false}
                    className="w-full h-full object-cover pointer-events-none"
                  />
                  <span className="absolute bottom-1 left-1 right-1 text-[10px] font-medium bg-black/75 text-white px-1.5 py-0.5 rounded truncate pointer-events-none">
                    {slot === 'leftAd' ? 'Left Vertical' : 'Bottom Horizontal'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Layout Library + Selected Slot Inspector */}
        <div className="space-y-5">
          {/* Layout Library */}
          <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-100">
              L-Shape Layout Library
            </h3>
            <div className="flex flex-wrap gap-2">
              {state.layouts.map((layout) => {
                const active = layout.id === activeLayout.id;
                return (
                  <div
                    key={layout.id}
                    className={`flex items-center rounded-md border overflow-hidden ${
                      active
                        ? 'border-amber-500/60 bg-amber-500/15'
                        : 'border-[#252D3A] bg-[#0B0E11]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void patchStudio({ activeLayoutId: layout.id })}
                      className={`px-3 py-1.5 text-xs font-medium ${
                        active ? 'text-amber-300' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {layout.name}
                    </button>
                    {!layout.isDefault && (
                      <button
                        type="button"
                        aria-label={`Delete ${layout.name}`}
                        onClick={() => void handleDeleteLayout(layout.id)}
                        className="px-2 py-1.5 text-red-400 hover:bg-red-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#222A36]">
              <input
                type="text"
                value={newLayoutName}
                onChange={(e) => setNewLayoutName(e.target.value)}
                placeholder="Save current design as new layout (e.g., Sponsor Final)"
                className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleSaveNewLayout()}
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Save Layout</span>
              </button>
            </div>
          </section>

          {/* Slot Selector & Inspector */}
          <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 bg-[#0B0E11] p-1 rounded-md">
                {(
                  [
                    { id: 'leftAd', label: 'Left Vertical' },
                    { id: 'bottomAd', label: 'Bottom Horizontal' },
                    { id: 'fullScreenAd', label: 'Full-Screen Ad' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedSlot(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                      selectedSlot === tab.id
                        ? 'bg-[#1E2632] text-amber-400'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label className="cursor-pointer flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-xs font-medium text-slate-100">
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {uploadingSlot === selectedSlot ? 'Uploading...' : 'Upload Image'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUploadAd(selectedSlot, e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="space-y-1.5 text-xs">
                <span className="text-slate-400 block">Advertisement Name</span>
                <input
                  type="text"
                  value={activePlacement.name}
                  onChange={(e) => updatePlacement(selectedSlot, { name: e.target.value })}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="text-slate-400 block">Visibility</span>
                <button
                  type="button"
                  onClick={() =>
                    updatePlacement(selectedSlot, { visible: !activePlacement.visible })
                  }
                  className={`w-full py-2 rounded-md text-xs font-semibold ${
                    activePlacement.visible
                      ? 'bg-amber-500/20 text-amber-400'
                      : 'bg-[#181E27] text-slate-400'
                  }`}
                >
                  {activePlacement.visible ? 'Visible' : 'Hidden'}
                </button>
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="text-slate-400 block">Border Color</span>
                <input
                  type="color"
                  value={activePlacement.borderColor}
                  onChange={(e) => updatePlacement(selectedSlot, { borderColor: e.target.value })}
                  className="w-full h-9 rounded-md bg-[#0B0E11] border border-[#2A3342] cursor-pointer"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Position X (%)</span>
                  <span className="font-mono text-amber-400">{activePlacement.x}%</span>
                </span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  step={0.5}
                  value={activePlacement.x}
                  onChange={(e) => updatePlacement(selectedSlot, { x: Number(e.target.value) })}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Position Y (%)</span>
                  <span className="font-mono text-amber-400">{activePlacement.y}%</span>
                </span>
                <input
                  type="number"
                  min={0}
                  max={95}
                  step={0.5}
                  value={activePlacement.y}
                  onChange={(e) => updatePlacement(selectedSlot, { y: Number(e.target.value) })}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Width (%)</span>
                  <span className="font-mono text-amber-400">{activePlacement.width}%</span>
                </span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  step={0.5}
                  value={activePlacement.width}
                  onChange={(e) => updatePlacement(selectedSlot, { width: Number(e.target.value) })}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Height (%)</span>
                  <span className="font-mono text-amber-400">{activePlacement.height}%</span>
                </span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  step={0.5}
                  value={activePlacement.height}
                  onChange={(e) => updatePlacement(selectedSlot, { height: Number(e.target.value) })}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Opacity</span>
                  <span className="font-mono text-amber-400">
                    {Math.round(activePlacement.opacity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.02}
                  value={activePlacement.opacity}
                  onChange={(e) => updatePlacement(selectedSlot, { opacity: Number(e.target.value) })}
                  className="w-full studio-slider mt-2"
                />
              </label>

              <label className="space-y-1.5 text-xs">
                <span className="flex justify-between text-slate-400">
                  <span>Border / Radius</span>
                  <span className="font-mono text-amber-400">
                    {activePlacement.borderWidth}px · {activePlacement.borderRadius}px
                  </span>
                </span>
                <div className="flex gap-2 mt-2">
                  <input
                    type="range"
                    min={0}
                    max={14}
                    value={activePlacement.borderWidth}
                    onChange={(e) =>
                      updatePlacement(selectedSlot, { borderWidth: Number(e.target.value) })
                    }
                    className="w-1/2 studio-slider"
                  />
                  <input
                    type="range"
                    min={0}
                    max={48}
                    value={activePlacement.borderRadius}
                    onChange={(e) =>
                      updatePlacement(selectedSlot, { borderRadius: Number(e.target.value) })
                    }
                    className="w-1/2 studio-slider"
                  />
                </div>
              </label>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
