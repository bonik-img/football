import React, { useEffect, useState } from 'react';
import {
  Camera,
  Copy,
  Check,
  QrCode,
  RefreshCw,
  Power,
  RotateCcw,
  Save,
  Sliders,
  KeyRound,
} from 'lucide-react';
import { BUILT_IN_FILTER_PRESETS, DEFAULT_CAMERA_FILTER } from '../../shared/presets';
import type {
  CameraDevice,
  CameraFilterSettings,
  CameraFpsOption,
  CameraInviteResponse,
  CameraQualityPreset,
  CameraSlotId,
  FilterPresetName,
} from '../../shared/types';
import { buildCanvasFilterString } from '../../shared/studioLogic';
import { studioApi } from '../utils/api';
import { useStudio } from '../utils/studioContext';

export const CamerasView: React.FC = () => {
  const {
    state,
    systemInfo,
    patchStudio,
    sendCameraQuality,
    sendCameraCommand,
    showToast,
  } = useStudio();

  const [activeCamId, setActiveCamId] = useState<CameraSlotId>(
    state.cameras[0]?.id || 'cam1',
  );
  const [invite, setInvite] = useState<CameraInviteResponse | null>(null);
  const [selectedUrl, setSelectedUrl] = useState('');
  const [loadingInvite, setLoadingInvite] = useState(false);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [customPresetName, setCustomPresetName] = useState('');

  const activeCamera: CameraDevice | undefined =
    state.cameras.find((c) => c.id === activeCamId) || state.cameras[0];

  useEffect(() => {
    if (activeCamera) {
      setRenameDraft(activeCamera.name);
    }
  }, [activeCamera?.id, activeCamera?.name]);

  const loadSlotInvite = async (slot: CameraSlotId) => {
    setLoadingInvite(true);
    try {
      const res = await studioApi.getCameraSlotInvite(slot);
      setInvite(res);
      setSelectedUrl(res.url);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoadingInvite(false);
    }
  };

  useEffect(() => {
    if (activeCamera) {
      void loadSlotInvite(activeCamera.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCamera?.id]);

  const handleRegenerateToken = async (slot: CameraSlotId) => {
    setRotatingToken(true);
    try {
      const res = await studioApi.regenerateCameraToken(slot);
      setInvite(res);
      setSelectedUrl(res.url);
      showToast(`Rotated isolated session token for /${slot}`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setRotatingToken(false);
    }
  };

  const handleSwitchLanUrl = async (url: string) => {
    setSelectedUrl(url);
    if (!invite) return;
    try {
      const { qrCodeDataUrl } = await studioApi.getQrCode(url);
      setInvite({ ...invite, url, qrCodeDataUrl });
    } catch {
      // Keep previous QR
    }
  };

  const handleCopyUrl = async () => {
    if (!selectedUrl) return;
    try {
      await navigator.clipboard.writeText(selectedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      showToast('Camera URL copied', 'success');
    } catch {
      showToast('Copy failed — please select and copy manually', 'error');
    }
  };

  const handleRenameSlot = async () => {
    if (!activeCamera) return;
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === activeCamera.name) return;
    try {
      await studioApi.updateCamera(activeCamera.id, { name: trimmed });
      showToast(`Renamed ${activeCamera.route} to "${trimmed}"`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const updateFilter = async (
    cam: CameraDevice,
    patch: Partial<CameraFilterSettings>,
  ) => {
    const nextFilter: CameraFilterSettings = {
      ...cam.filter,
      ...patch,
      presetName: patch.presetName || 'Custom',
    };
    await studioApi.updateCamera(cam.id, { filter: nextFilter });
  };

  const saveFilterPreset = async (cam: CameraDevice) => {
    const name = customPresetName.trim();
    if (!name) {
      showToast('Enter a name for the preset', 'error');
      return;
    }
    const preset = {
      id: `preset-${Date.now()}`,
      name,
      settings: { ...cam.filter, presetName: 'Custom' as const },
    };
    await patchStudio({
      savedFilterPresets: [...state.savedFilterPresets, preset],
    });
    setCustomPresetName('');
    showToast(`Saved filter preset "${name}"`, 'success');
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 max-w-[1500px] mx-auto">
      {/* Selected Slot QR Code & Direct URL Card */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
              <QrCode className="h-4 w-4 text-amber-400" />
              <span>
                {activeCamera
                  ? `${activeCamera.name} (${activeCamera.route})`
                  : 'Connect Smartphone Camera'}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Each slot (<code className="font-mono text-slate-300">/cam1</code> –{' '}
              <code className="font-mono text-slate-300">/cam6</code>) has its own isolated session
              token. Tokens from one slot cannot connect to another slot.
            </p>
          </div>
          {activeCamera && (
            <button
              type="button"
              disabled={rotatingToken}
              onClick={() => void handleRegenerateToken(activeCamera.id)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-md border border-[#2A3342] bg-[#181E27] hover:bg-[#232C3A] text-slate-200 text-xs font-medium whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <span>{rotatingToken ? 'Rotating...' : 'Regenerate Token'}</span>
            </button>
          )}
        </div>

        {loadingInvite && !invite ? (
          <div className="py-8 text-xs text-slate-400">Generating QR code...</div>
        ) : invite ? (
          <div className="grid grid-cols-1 md:grid-cols-[190px_1fr] gap-5 pt-4 border-t border-[#222A36] items-center">
            <div className="bg-white p-2 rounded-lg w-44 h-44 mx-auto md:mx-0 shrink-0">
              <img
                src={invite.qrCodeDataUrl}
                alt={`QR code for ${invite.route}`}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-amber-400 bg-amber-500/15 px-2.5 py-1 rounded">
                  {invite.route}
                </span>
                <span className="text-sm font-semibold text-slate-100">
                  {activeCamera?.name || invite.cameraName}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  readOnly
                  value={selectedUrl}
                  aria-label="Direct camera URL"
                  className="flex-1 min-w-0 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs font-mono text-slate-200"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-slate-100 text-xs font-medium whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy URL'}</span>
                </button>
                <a
                  href={selectedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center px-3.5 py-2 rounded-md border border-[#2A3342] hover:border-amber-500/50 text-amber-300 text-xs font-medium whitespace-nowrap"
                >
                  Open Slot Page
                </a>
              </div>

              {invite.allUrls.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span>Detected LAN addresses:</span>
                  {invite.allUrls.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => void handleSwitchLanUrl(u)}
                      className={`font-mono px-2 py-1 rounded ${
                        selectedUrl === u
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-[#181E27] text-slate-300 hover:text-white'
                      }`}
                    >
                      {new URL(u).host}
                    </button>
                  ))}
                </div>
              )}

              {systemInfo && !systemInfo.httpsConfigured && (
                <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-md px-3 py-2">
                  Physical phones over local Wi-Fi require HTTPS for camera access. Run{' '}
                  <code className="font-mono text-amber-200">node scripts/setup-https.mjs</code> and
                  set <code className="font-mono text-amber-200">ENABLE_LOCAL_HTTPS=true</code> in{' '}
                  <code className="font-mono">.env</code>.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* 6 Dedicated Slots List + Selected Camera Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-6">
        {/* Camera Slot Cards */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-200">
            Dedicated Slots (/cam1 – /cam6)
          </h2>
          <div className="space-y-2.5">
            {state.cameras.map((cam) => {
              const selected = activeCamera?.id === cam.id;
              return (
                <div
                  key={cam.id}
                  className={`bg-[#12161C] border rounded-lg p-3.5 space-y-2.5 transition-colors ${
                    selected ? 'border-amber-500/70' : 'border-[#222A36]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveCamId(cam.id)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="flex items-center gap-2">
                        <Camera className="h-4 w-4 text-amber-400 shrink-0" />
                        <span className="text-sm font-semibold text-slate-100 truncate">
                          {cam.name}
                        </span>
                        <span className="font-mono text-[11px] text-amber-400/90 shrink-0">
                          {cam.route}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-400 mt-1">
                        {cam.quality.resolution} · {cam.quality.fps} fps · {cam.stats.health}
                      </p>
                    </button>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        cam.status === 'connected'
                          ? 'text-emerald-400'
                          : cam.status === 'waiting'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {cam.status === 'connected'
                        ? 'Connected'
                        : cam.status === 'waiting'
                          ? 'Waiting'
                          : 'Offline'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 pt-2 border-t border-[#1E2530]">
                    <button
                      type="button"
                      onClick={() => sendCameraCommand(cam.id, 'reconnect')}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#181E27] hover:bg-[#232C3A] text-xs text-slate-200"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Reconnect</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCameraCommand(cam.id, 'disconnect')}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 rounded bg-[#181E27] hover:bg-[#232C3A] text-xs text-slate-200"
                    >
                      <Power className="h-3 w-3" />
                      <span>Disconnect</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Per-Camera Name, Quality + Color Filter Panel */}
        {activeCamera ? (
          <section className="space-y-5">
            {/* Slot Name Editor */}
            <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="flex-1 space-y-1 text-xs">
                <span className="text-slate-400 block">
                  Slot Label ({activeCamera.route})
                </span>
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRenameSlot();
                  }}
                  className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleRenameSlot()}
                className="sm:mt-5 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold whitespace-nowrap"
              >
                Save Name
              </button>
            </div>

            {/* Quality Control */}
            <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">
                    Quality Control — {activeCamera.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Individual settings per camera. AUTO mode adjusts bitrate, resolution, and FPS based on network packet loss and RTT.
                  </p>
                </div>
                <div className="flex items-center gap-1 bg-[#0B0E11] p-1 rounded-md">
                  {(['auto', 'manual'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        sendCameraQuality(activeCamera.id, {
                          ...activeCamera.quality,
                          mode,
                        })
                      }
                      className={`px-3 py-1.5 text-xs font-semibold rounded uppercase transition-colors ${
                        activeCamera.quality.mode === mode
                          ? 'bg-amber-500 text-[#0B0E11]'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="space-y-1.5 text-xs">
                  <span className="text-slate-400 block">Resolution</span>
                  <select
                    value={activeCamera.quality.resolution}
                    disabled={activeCamera.quality.mode === 'auto'}
                    onChange={(e) =>
                      sendCameraQuality(activeCamera.id, {
                        ...activeCamera.quality,
                        resolution: e.target.value as CameraQualityPreset,
                      })
                    }
                    className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100 font-mono disabled:opacity-50"
                  >
                    <option value="480p">480p</option>
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                  </select>
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="text-slate-400 block">Frame Rate</span>
                  <select
                    value={activeCamera.quality.fps}
                    disabled={activeCamera.quality.mode === 'auto'}
                    onChange={(e) =>
                      sendCameraQuality(activeCamera.id, {
                        ...activeCamera.quality,
                        fps: Number(e.target.value) as CameraFpsOption,
                      })
                    }
                    className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100 font-mono disabled:opacity-50"
                  >
                    <option value={15}>15 FPS (Low CPU)</option>
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="text-slate-400 flex justify-between">
                    <span>Bitrate</span>
                    <span className="font-mono text-amber-400">
                      {activeCamera.quality.bitrateKbps} kbps
                    </span>
                  </span>
                  <input
                    type="range"
                    min={600}
                    max={6000}
                    step={100}
                    disabled={activeCamera.quality.mode === 'auto'}
                    value={activeCamera.quality.bitrateKbps}
                    onChange={(e) =>
                      sendCameraQuality(activeCamera.id, {
                        ...activeCamera.quality,
                        bitrateKbps: Number(e.target.value),
                      })
                    }
                    className="w-full studio-slider mt-2 disabled:opacity-50"
                  />
                </label>
              </div>
            </div>

            {/* Per-Camera Color & Filter System */}
            <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Color Grading & Filter — {activeCamera.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => void updateFilter(activeCamera, DEFAULT_CAMERA_FILTER)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-xs text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="text-[11px] font-mono text-slate-400 bg-[#0B0E11] px-3 py-2 rounded border border-[#1E2530] truncate">
                Applied to Canvas & Output: {buildCanvasFilterString(activeCamera.filter)}
              </div>

              {/* Built-in & Saved Presets */}
              <div className="flex flex-wrap gap-1.5">
                {BUILT_IN_FILTER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      void updateFilter(activeCamera, {
                        ...preset.settings,
                        presetName: preset.name as FilterPresetName,
                      })
                    }
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                      activeCamera.filter.presetName === preset.name
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                        : 'bg-[#0B0E11] border-[#252D3A] text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset.name}
                  </button>
                ))}
                {state.savedFilterPresets
                  .filter((p) => !BUILT_IN_FILTER_PRESETS.some((b) => b.id === p.id))
                  .map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => void updateFilter(activeCamera, preset.settings)}
                      className="px-3 py-1.5 rounded-md text-xs font-medium border border-orange-500/40 bg-orange-500/10 text-orange-300"
                    >
                      {preset.name}
                    </button>
                  ))}
              </div>

              {/* Filter Sliders */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                {[
                  { key: 'brightness', label: 'Brightness', min: 20, max: 200, unit: '%' },
                  { key: 'contrast', label: 'Contrast', min: 20, max: 200, unit: '%' },
                  { key: 'saturation', label: 'Saturation', min: 0, max: 200, unit: '%' },
                  { key: 'temperature', label: 'Temperature', min: -50, max: 50, unit: '' },
                  { key: 'hue', label: 'Hue', min: -180, max: 180, unit: '°' },
                  { key: 'blur', label: 'Blur', min: 0, max: 10, step: 0.5, unit: 'px' },
                  { key: 'grayscale', label: 'Grayscale', min: 0, max: 100, unit: '%' },
                  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100, unit: '' },
                ].map((ctrl) => {
                  const val = activeCamera.filter[ctrl.key as keyof CameraFilterSettings] as number;
                  return (
                    <label key={ctrl.key} className="space-y-1.5 text-xs">
                      <span className="flex items-center justify-between text-slate-300">
                        <span>{ctrl.label}</span>
                        <span className="font-mono tabular-nums text-amber-400">
                          {val}
                          {ctrl.unit}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step || 1}
                        value={val}
                        onChange={(e) =>
                          void updateFilter(activeCamera, {
                            [ctrl.key]: Number(e.target.value),
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </label>
                  );
                })}
              </div>

              {/* Save Custom Filter Preset */}
              <div className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[#222A36]">
                <input
                  type="text"
                  value={customPresetName}
                  onChange={(e) => setCustomPresetName(e.target.value)}
                  placeholder="Custom preset name (e.g., Night Floodlights)"
                  className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void saveFilterPreset(activeCamera)}
                  className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-xs font-medium text-slate-100 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Preset</span>
                </button>
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-10 flex items-center justify-center text-sm text-slate-400">
            Select or add a camera to configure Quality Control and Color Filters.
          </div>
        )}
      </div>
    </div>
  );
};
