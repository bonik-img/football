import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Play,
  Square,
  Save,
  ShieldCheck,
  Mic,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import type { OutputResolutionId, StreamSettingsPublic } from '../../shared/types';
import { studioApi } from '../utils/api';
import { studioAudioMixer } from '../utils/audioMixer';
import { useStudio } from '../utils/studioContext';

export const StreamingSettingsView: React.FC = () => {
  const {
    state,
    systemInfo,
    metrics,
    streamStatus,
    audioLevel,
    toggleLowResourceMode,
    startLiveBroadcast,
    stopLiveBroadcast,
    showToast,
  } = useStudio();

  const [form, setForm] = useState<StreamSettingsPublic>(state.streamSettings);
  const [streamKeyInput, setStreamKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    setForm(state.streamSettings);
  }, [state.streamSettings]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => setAudioDevices(list.filter((d) => d.kind === 'audioinput')))
      .catch(() => {});
  }, []);

  const handleSave = async (clearKey = false) => {
    setSaving(true);
    try {
      const updated = await studioApi.saveStreamSettings({
        ...form,
        streamKey: streamKeyInput.trim() || undefined,
        clearStreamKey: clearKey,
      });
      setForm(updated);
      setStreamKeyInput(''); // Never linger plaintext key in component state
      showToast(
        clearKey
          ? 'Stream key cleared from server'
          : 'Streaming settings saved securely on server',
        'success',
      );
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleMic = async () => {
    const nextEnabled = !form.audio.micEnabled;
    try {
      await studioAudioMixer.setMicrophone(
        nextEnabled,
        form.audio.micDeviceId,
        form.audio.micVolume,
      );
      const nextForm = {
        ...form,
        audio: { ...form.audio, micEnabled: nextEnabled },
      };
      setForm(nextForm);
      await studioApi.saveStreamSettings(nextForm);
      showToast(nextEnabled ? 'PC microphone enabled' : 'PC microphone muted', 'info');
    } catch {
      showToast('Microphone permission denied or device unavailable', 'error');
    }
  };

  const isLive = streamStatus.status === 'live';
  const isConnecting = streamStatus.status === 'connecting';

  return (
    <div className="p-4 lg:p-6 max-w-[1100px] mx-auto space-y-6">
      {/* Error banner with Retry */}
      {streamStatus.status === 'error' && (
        <div className="bg-red-500/10 border border-red-500/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-red-200">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{streamStatus.errorMessage || 'Streaming error'}</p>
              {streamStatus.errorMessageBn && (
                <p className="text-xs text-red-200/80 mt-0.5">{streamStatus.errorMessageBn}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void startLiveBroadcast()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Live</span>
          </button>
        </div>
      )}

      {/* Facebook RTMPS & Stream Key */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Facebook Live RTMPS Output
            </h2>
            <p className="text-xs text-slate-400">
              Paste your Stream Key from Facebook Live Producer. The key is encrypted on the server and never stored in browser storage, logs, or API responses.
            </p>
          </div>
          <span className="flex items-center gap-1.5 text-xs text-emerald-400 shrink-0">
            <ShieldCheck className="h-4 w-4" />
            <span>Server Encrypted</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <label className="space-y-1.5 text-xs">
            <span className="text-slate-300 block">Facebook RTMPS Server URL</span>
            <input
              type="text"
              value={form.rtmpsUrl}
              onChange={(e) => setForm({ ...form, rtmpsUrl: e.target.value })}
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2.5 font-mono text-slate-100"
            />
          </label>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">
                Facebook Stream Key{' '}
                {form.hasStreamKey && (
                  <span className="text-emerald-400 font-mono ml-2">
                    (Saved: {form.streamKeyPreview})
                  </span>
                )}
              </span>
              {form.hasStreamKey && (
                <button
                  type="button"
                  onClick={() => void handleSave(true)}
                  className="text-red-400 hover:underline text-[11px]"
                >
                  Clear saved key
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={streamKeyInput}
                autoComplete="off"
                placeholder={
                  form.hasStreamKey
                    ? 'Enter new key only if you want to replace the saved key'
                    : 'Paste Stream Key from Facebook Live Producer...'
                }
                onChange={(e) => setStreamKeyInput(e.target.value)}
                className="flex-1 bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2.5 font-mono text-slate-100"
              />
              <button
                type="button"
                aria-label={showKey ? 'Hide stream key' : 'Show stream key'}
                onClick={() => setShowKey((prev) => !prev)}
                className="px-3 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-slate-200"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#222A36]">
          <label className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Output Resolution (16:9)</span>
            <select
              value={form.resolution}
              onChange={(e) =>
                setForm({ ...form, resolution: e.target.value as OutputResolutionId })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
            >
              <option value="1920x1080">1920 × 1080 (Full HD 16:9)</option>
              <option value="1280x720">1280 × 720 (HD 16:9)</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Output FPS</span>
            <select
              value={form.fps}
              onChange={(e) =>
                setForm({ ...form, fps: Number(e.target.value) as 24 | 30 | 60 })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 font-mono text-slate-100"
            >
              <option value={24}>24 FPS</option>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="flex justify-between text-slate-400">
              <span>Video Bitrate</span>
              <span className="font-mono text-amber-400">{form.videoBitrateKbps} kbps</span>
            </span>
            <input
              type="range"
              min={1200}
              max={9000}
              step={100}
              value={form.videoBitrateKbps}
              onChange={(e) =>
                setForm({ ...form, videoBitrateKbps: Number(e.target.value) })
              }
              className="w-full studio-slider mt-2"
            />
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Encoder</span>
            <select
              value={form.encoderPreference}
              onChange={(e) =>
                setForm({
                  ...form,
                  encoderPreference: e.target.value as 'auto' | 'hardware' | 'cpu',
                })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
            >
              <option value="auto">Auto (Prefer Intel QSV / HW)</option>
              <option value="hardware">Hardware GPU (Verified Only)</option>
              <option value="cpu">CPU Fallback (libx264 ultrafast)</option>
            </select>
          </label>
        </div>

        {(form.resolution === '1920x1080' || form.fps >= 60) && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-md bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Low-End PC Notice:</strong> 1920×1080 / 60 FPS requires strong CPU/GPU headroom. On <strong>4GB RAM · Intel Core i3 7th Gen</strong> PCs, keep <strong>1280×720 · 30 FPS</strong> for stable streaming.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#222A36]">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-[#1D2531] hover:bg-[#273242] text-slate-100 text-xs font-semibold"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Settings'}</span>
          </button>

          {isLive || isConnecting ? (
            <button
              type="button"
              onClick={() => void stopLiveBroadcast()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop Live Stream</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startLiveBroadcast()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Start Live to Facebook</span>
            </button>
          )}
        </div>
      </section>

      {/* Audio Management */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Audio Management</h2>
            <p className="text-xs text-slate-400">
              Mix PC microphone and connected phone camera audio tracks into your Facebook live output.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold ${
              form.audio.micEnabled
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-[#1D2531] text-slate-300'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            <span>{form.audio.micEnabled ? 'Mic Active' : 'Enable PC Mic'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Microphone Device</span>
            <select
              value={form.audio.micDeviceId}
              onChange={(e) =>
                setForm({
                  ...form,
                  audio: { ...form.audio, micDeviceId: e.target.value },
                })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
            >
              <option value="default">System Default Microphone</option>
              {audioDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Microphone'}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="text-slate-400 block">Audio Source Mode</span>
            <select
              value={form.audio.sourceMode}
              onChange={(e) =>
                setForm({
                  ...form,
                  audio: {
                    ...form.audio,
                    sourceMode: e.target.value as 'mixed' | 'mic-only' | 'camera-only' | 'video-only',
                  },
                })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
            >
              <option value="mixed">Mixed (PC Mic + Cameras + Video Ads)</option>
              <option value="mic-only">PC Microphone Only</option>
              <option value="camera-only">Phone Camera Audio Only</option>
              <option value="video-only">Video Ad Audio Only</option>
            </select>
          </label>

          <label className="space-y-1.5 text-xs">
            <span className="flex justify-between text-slate-400">
              <span>Master Volume</span>
              <span className="font-mono text-amber-400">{form.audio.masterVolume}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={150}
              value={form.audio.masterVolume}
              onChange={(e) =>
                setForm({
                  ...form,
                  audio: { ...form.audio, masterVolume: Number(e.target.value) },
                })
              }
              className="w-full studio-slider mt-2"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] text-slate-400">Live Mixed Audio Level</span>
          <div className="h-2.5 w-full bg-[#0B0E11] rounded-full overflow-hidden">
            <div
              className="h-full transition-all duration-100 rounded-full"
              style={{
                width: `${audioLevel}%`,
                background:
                  audioLevel > 85 ? '#ef4444' : audioLevel > 65 ? '#f59e0b' : '#22c55e',
              }}
            />
          </div>
        </div>
      </section>

      {/* Low Resource Mode */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-100">Low Resource Mode</h2>
          <p className="text-xs text-slate-400 max-w-2xl">
            Lowers dashboard preview resolution/FPS, disables non-essential overlay animations, and slows background telemetry polling to reduce CPU/GPU usage. Does{' '}
            <strong className="text-slate-200">not</strong> change your selected Facebook Live output resolution ({state.resolution.replace('x', '×')}) or FPS ({state.streamSettings.fps}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleLowResourceMode()}
          className={`px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
            state.lowResourceMode
              ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
              : 'bg-[#1D2531] border border-[#2A3342] text-slate-200 hover:bg-[#273242]'
          }`}
        >
          {state.lowResourceMode ? 'Enabled — Disable' : 'Enable Low Resource'}
        </button>
      </section>

      {/* FFmpeg, GPU & Local Environment Info */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 space-y-3 text-xs">
        <h2 className="text-sm font-semibold text-slate-100">
          Server Encoding, GPU &amp; LAN Environment
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-slate-300">
          <div className="bg-[#0B0E11] rounded-md p-3 space-y-1">
            <p className="text-slate-400">FFmpeg Engine</p>
            <p className={systemInfo?.ffmpeg.available ? 'text-emerald-400 font-mono' : 'text-red-400'}>
              {systemInfo?.ffmpeg.available
                ? systemInfo.ffmpeg.version
                : 'Not detected on PATH'}
            </p>
          </div>
          <div className="bg-[#0B0E11] rounded-md p-3 space-y-1">
            <p className="text-slate-400">Verified H.264 Encoders (Runtime Tested)</p>
            <p className="font-mono text-slate-200">
              {systemInfo?.ffmpeg.available
                ? [
                    ...systemInfo.ffmpeg.hardwareEncoders,
                    ...(systemInfo.ffmpeg.cpuEncoder ? [`${systemInfo.ffmpeg.cpuEncoder} (ultrafast)`] : []),
                  ].join(', ') || 'None detected'
                : '—'}
            </p>
            {systemInfo?.ffmpeg.listedHardwareEncoders &&
              systemInfo.ffmpeg.listedHardwareEncoders.length >
                systemInfo.ffmpeg.hardwareEncoders.length && (
                <p className="text-[11px] text-amber-300/90">
                  Listed but failed runtime test:{' '}
                  {systemInfo.ffmpeg.listedHardwareEncoders
                    .filter((e) => !systemInfo.ffmpeg.hardwareEncoders.includes(e))
                    .join(', ')}
                </p>
              )}
          </div>
          <div className="bg-[#0B0E11] rounded-md p-3 space-y-1">
            <p className="text-slate-400">Host CPU / RAM / GPU</p>
            <p className="font-mono text-slate-200">
              {systemInfo?.cpuCores ? `${systemInfo.cpuCores} threads` : '—'} ·{' '}
              {systemInfo?.ramTotalMb
                ? `${(systemInfo.ramTotalMb / 1024).toFixed(1)} GB RAM`
                : '—'}{' '}
              ·{' '}
              {metrics && metrics.gpuUsagePct !== null
                ? `${metrics.gpuName || 'GPU'} ${metrics.gpuUsagePct.toFixed(0)}%`
                : 'GPU N/A'}
            </p>
          </div>
          <div className="bg-[#0B0E11] rounded-md p-3 space-y-1">
            <p className="text-slate-400">Detected LAN IP Addresses</p>
            <p className="font-mono text-slate-200">
              {systemInfo?.lanIps.join(', ') || '—'} (Port {systemInfo?.port || 3000})
            </p>
          </div>
          <div className="bg-[#0B0E11] rounded-md p-3 space-y-1 md:col-span-2">
            <p className="text-slate-400">Local HTTPS Certificate</p>
            <p className={systemInfo?.httpsConfigured ? 'text-emerald-400' : 'text-amber-300'}>
              {systemInfo?.httpsConfigured
                ? 'Configured in storage/certs/'
                : 'Run node scripts/setup-https.mjs for phone camera HTTPS'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
