import React, { useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import type { SceneConfig } from '../../shared/types';
import { BroadcastMonitor } from '../components/BroadcastMonitor';
import { useStudio } from '../utils/studioContext';

export const SceneManagerView: React.FC = () => {
  const { state, patchStudio, switchScene, showToast } = useStudio();
  const [newSceneName, setNewSceneName] = useState('');

  const handleSaveCurrentAsScene = async () => {
    const name = newSceneName.trim();
    if (!name) {
      showToast('Enter a scene name', 'error');
      return;
    }
    const scene: SceneConfig = {
      id: `scene-${Date.now()}`,
      name,
      type: 'custom',
      isDefault: false,
      cameraId: state.programCameraId,
      showScoreboard: state.scoreboard.enabled,
      showLogo: state.logo.enabled,
      adMode: state.adMode,
      layoutId: state.activeLayoutId,
      showTicker: state.ticker.enabled,
      bgColor: '#0b0e11',
    };
    await patchStudio({
      scenes: [...state.scenes, scene],
      programSceneId: scene.id,
      previewSceneId: scene.id,
    });
    setNewSceneName('');
    showToast(`Saved scene "${name}"`, 'success');
  };

  const handleDeleteScene = async (id: string) => {
    const target = state.scenes.find((s) => s.id === id);
    if (!target || target.isDefault) return;
    const next = state.scenes.filter((s) => s.id !== id);
    await patchStudio({
      scenes: next,
      programSceneId:
        state.programSceneId === id ? 'scene-main' : state.programSceneId,
      previewSceneId:
        state.previewSceneId === id ? 'scene-main' : state.previewSceneId,
    });
    showToast(`Deleted scene "${target.name}"`, 'info');
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1550px] mx-auto grid grid-cols-1 xl:grid-cols-[440px_1fr] gap-6 items-start">
      <div className="xl:sticky xl:top-20 max-w-[440px] mx-auto w-full">
        <BroadcastMonitor mode="program" label="Active Program Scene (16:9)" />
      </div>

      <div className="space-y-6">
        <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Save Current Broadcast Setup as Scene
              </h2>
              <p className="text-xs text-slate-400">
                Stores active camera, scoreboard, logo, L-shape layout, ad mode, and ticker visibility.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newSceneName}
              onChange={(e) => setNewSceneName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSaveCurrentAsScene()}
              placeholder="Custom scene name (e.g., Halftime Sponsor)"
              className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleSaveCurrentAsScene()}
              className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Save Scene</span>
            </button>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {state.scenes.map((scene) => {
            const isProgram = state.programSceneId === scene.id;
            const isPreview = state.previewSceneId === scene.id;
            const layoutName =
              state.layouts.find((l) => l.id === scene.layoutId)?.name || 'Main L-Shape';
            return (
              <div
                key={scene.id}
                className={`bg-[#12161C] border rounded-lg p-4 space-y-3 ${
                  isProgram
                    ? 'border-red-500/70'
                    : isPreview
                      ? 'border-amber-500/60'
                      : 'border-[#222A36]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-amber-400 shrink-0" />
                      <h3 className="text-sm font-semibold text-slate-100 truncate">
                        {scene.name}
                      </h3>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Ad: {scene.adMode} · Layout: {layoutName} · Score: {scene.showScoreboard ? 'On' : 'Off'} · Logo: {scene.showLogo ? 'On' : 'Off'} · Ticker: {scene.showTicker ? 'On' : 'Off'}
                    </p>
                  </div>
                  {!scene.isDefault && (
                    <button
                      type="button"
                      aria-label={`Delete scene ${scene.name}`}
                      onClick={() => void handleDeleteScene(scene.id)}
                      className="p-1.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex gap-2 pt-2 border-t border-[#1E2530]">
                  <button
                    type="button"
                    onClick={() => void switchScene(scene.id, 'preview')}
                    className="flex-1 py-2 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-xs font-medium text-slate-200"
                  >
                    Send to Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => void switchScene(scene.id, 'program')}
                    className={`flex-1 py-2 rounded-md text-xs font-semibold transition-colors ${
                      isProgram
                        ? 'bg-red-600/20 text-red-300'
                        : 'bg-amber-500 hover:bg-amber-400 text-[#0B0E11]'
                    }`}
                  >
                    {isProgram ? 'On Air' : 'Go Live'}
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
};
