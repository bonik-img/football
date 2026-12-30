import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { Camera, RefreshCw, Repeat, Square, Play, AlertTriangle, Wifi } from 'lucide-react';
import type {
  CameraFpsOption,
  CameraQualityPreset,
  CameraQualitySettings,
  CameraSlotId,
} from '../../shared/types';
import {
  computeAdaptiveQuality,
  getQualityDimensions,
} from '../../shared/studioLogic';

interface PhoneCameraViewProps {
  slotId: CameraSlotId;
}

export const PhoneCameraView: React.FC<PhoneCameraViewProps> = ({ slotId }) => {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token') || '';
  const routeLabel = `/${slotId}`;

  const [status, setStatus] = useState<
    'idle' | 'connecting' | 'connected' | 'streaming' | 'error'
  >(token ? 'connecting' : 'error');
  const [errorMsg, setErrorMsg] = useState<string>(
    token
      ? ''
      : `${routeLabel} এর জন্য বৈধ Session Token পাওয়া যায়নি। Dashboard-এর Cameras পাতা থেকে এই স্লটের QR Code স্ক্যান করুন।`,
  );
  const [cameraName, setCameraName] = useState(`Camera ${slotId.replace('cam', '')}`);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [quality, setQuality] = useState<CameraQualitySettings>({
    mode: 'auto',
    resolution: '720p',
    fps: 30,
    bitrateKbps: 2200,
  });
  const [networkInfo, setNetworkInfo] = useState<{
    health: 'good' | 'fair' | 'poor';
    rttMs: number;
    packetLossPct: number;
    actualRes: string;
    actualFps: number;
  }>({ health: 'good', rttMs: 0, packetLossPct: 0, actualRes: '', actualFps: 0 });
  const [capabilityNote, setCapabilityNote] = useState('');
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const statsTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Already released
      }
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock) {
        wakeLockRef.current = await nav.wakeLock.request('screen');
        setWakeLockActive(true);
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const cleanupPeer = useCallback(() => {
    if (statsTimerRef.current) {
      clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    cleanupPeer();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    void releaseWakeLock();
    setStatus('connected');
  }, [cleanupPeer, releaseWakeLock]);

  const sendOffer = useCallback(async () => {
    const socket = socketRef.current;
    const stream = streamRef.current;
    if (!socket || !stream) return;

    cleanupPeer();
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream);
    });

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        socket.emit('webrtc:ice-candidate', { candidate: ev.candidate });
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('webrtc:offer', { sdp: offer });

    // Real WebRTC stats loop + AUTO adaptive quality monitoring
    statsTimerRef.current = setInterval(async () => {
      if (!pcRef.current || !socketRef.current) return;
      try {
        const report = await pcRef.current.getStats();
        let bitrateKbps = 0;
        let packetLossPct = 0;
        let rttMs = 0;
        let actualWidth = 0;
        let actualHeight = 0;
        let actualFps = 0;

        report.forEach((stat) => {
          if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
            actualWidth = Number(stat.frameWidth || 0);
            actualHeight = Number(stat.frameHeight || 0);
            actualFps = Number(stat.framesPerSecond || 0);
          }
          if (stat.type === 'remote-inbound-rtp' && stat.kind === 'video') {
            rttMs = Math.round(Number(stat.roundTripTime || 0) * 1000);
            if (typeof stat.fractionLost === 'number') {
              packetLossPct = Math.round(stat.fractionLost * 1000) / 10;
            }
          }
          if (stat.type === 'candidate-pair' && stat.state === 'succeeded') {
            if (typeof stat.availableOutgoingBitrate === 'number') {
              bitrateKbps = Math.round(stat.availableOutgoingBitrate / 1000);
            }
          }
        });

        const health =
          packetLossPct >= 5 || rttMs >= 260
            ? 'poor'
            : packetLossPct >= 2 || rttMs >= 150
              ? 'fair'
              : 'good';

        setNetworkInfo({
          health,
          rttMs,
          packetLossPct,
          actualRes: actualWidth && actualHeight ? `${actualWidth}×${actualHeight}` : '',
          actualFps: Math.round(actualFps),
        });

        socketRef.current.emit('camera:stats', {
          bitrateKbps,
          packetLossPct,
          rttMs,
          actualWidth,
          actualHeight,
          actualFps,
          health,
        });

        setQuality((prev) => {
          if (prev.mode !== 'auto') return prev;
          const adapted = computeAdaptiveQuality(prev, {
            packetLossPct,
            rttMs,
            bitrateKbps,
          });
          return adapted.next;
        });
      } catch {
        // Ignore transient stats errors
      }
    }, 3000);
  }, [cleanupPeer]);

  const startCamera = useCallback(
    async (overrideFacing?: 'environment' | 'user', overrideQuality?: CameraQualitySettings) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setErrorMsg(
          'এই ব্রাউজারে ক্যামেরা চালু করা যায়নি। HTTPS URL ব্যবহার করুন (node scripts/setup-https.mjs)।',
        );
        return;
      }

      const activeFacing = overrideFacing || facingMode;
      const q = overrideQuality || quality;
      const dims = getQualityDimensions(q.resolution);

      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: activeFacing },
            width: { ideal: dims.width },
            height: { ideal: dims.height },
            frameRate: { ideal: q.fps, max: q.fps },
          },
          audio: true,
        });
        streamRef.current = mediaStream;
        // Detect if device supports the requested resolution/FPS honestly
        const vTrack = mediaStream.getVideoTracks()[0];
        if (vTrack && typeof vTrack.getCapabilities === 'function') {
          const caps = vTrack.getCapabilities() as {
            width?: { max?: number };
            frameRate?: { max?: number };
          };
          const settings = vTrack.getSettings();
          if (
            (caps.width?.max && caps.width.max < dims.width) ||
            (caps.frameRate?.max && caps.frameRate.max < q.fps)
          ) {
            setCapabilityNote(
              `ফোনের ক্যামেরা সর্বোচ্চ ${settings.width || '?'}×${settings.height || '?'} · ${Math.round(settings.frameRate || 0)}fps সাপোর্ট করছে।`,
            );
          } else {
            setCapabilityNote('');
          }
        }
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          await videoRef.current.play().catch(() => {});
        }
        setErrorMsg('');
        setStatus('streaming');
        await requestWakeLock();
        socketRef.current?.emit('camera:meta', {
          name: cameraName,
          facingMode: activeFacing,
        });
        await sendOffer();
      } catch (err) {
        const name = (err as DOMException)?.name;
        setStatus('error');
        if (name === 'NotAllowedError') {
          setErrorMsg(
            'Camera Permission বাতিল করা হয়েছে। ব্রাউজার সেটিংস থেকে Camera ও Microphone Allow করুন।',
          );
        } else if (name === 'NotFoundError') {
          setErrorMsg('এই ডিভাইসে কোনো ক্যামেরা পাওয়া যায়নি।');
        } else {
          setErrorMsg(`ক্যামেরা চালু করা যায়নি: ${(err as Error).message}`);
        }
      }
    },
    [cameraName, facingMode, quality, requestWakeLock, sendOffer],
  );

  // Connect signaling socket
  useEffect(() => {
    if (!token) return;
    const socket = io({
      query: { role: 'camera', slot: slotId, token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('camera:ready', ({ camera }) => {
      if (camera) {
        setCameraName(camera.name || 'Phone Camera');
        if (camera.quality) setQuality(camera.quality);
      }
      setStatus((prev) => (prev === 'streaming' ? 'streaming' : 'connected'));
    });

    socket.on('camera:error', ({ messageBn, message }) => {
      setStatus('error');
      setErrorMsg(messageBn || message || 'Camera authentication failed.');
    });

    socket.on('camera:request-offer', () => {
      if (streamRef.current) {
        void sendOffer();
      }
    });

    socket.on('camera:apply-quality', (nextQuality: CameraQualitySettings) => {
      setQuality(nextQuality);
      if (streamRef.current) {
        void startCamera(facingMode, nextQuality);
      }
    });

    socket.on('webrtc:answer', async ({ sdp }: { sdp: RTCSessionDescriptionInit }) => {
      if (pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
        } catch {
          // Ignore stale answer
        }
      }
    });

    socket.on(
      'webrtc:ice-candidate',
      async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
        if (pcRef.current && candidate) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // Ignore late candidate
          }
        }
      },
    );

    socket.on('camera:remote-disconnect', () => {
      stopCamera();
      setErrorMsg('Studio থেকে ক্যামেরা ডিসকানেক্ট করা হয়েছে।');
    });

    return () => {
      stopCamera();
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotId, token]);

  const flipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (status === 'streaming') {
      void startCamera(next);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-slate-100 flex flex-col max-w-2xl mx-auto">
      <header className="px-4 py-3 border-b border-[#222A36] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Camera className="h-5 w-5 text-amber-400 shrink-0" />
          <span className="font-mono text-xs font-semibold text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded shrink-0">
            {routeLabel}
          </span>
          <span className="font-[var(--font-display)] text-lg font-bold tracking-wide truncate">
            {cameraName}
          </span>
        </div>
        <span
          className={`text-xs font-medium shrink-0 ${
            status === 'streaming'
              ? 'text-emerald-400'
              : status === 'connected'
                ? 'text-amber-400'
                : status === 'error'
                  ? 'text-red-400'
                  : 'text-slate-400'
          }`}
        >
          {status === 'streaming'
            ? 'Live Sending'
            : status === 'connected'
              ? 'Ready'
              : status === 'connecting'
                ? 'Connecting...'
                : 'Error'}
        </span>
      </header>

      <main className="flex-1 p-4 space-y-4">
        {/* 16:9 Landscape Camera Preview */}
        <div className="relative w-full aspect-video bg-black rounded-xl overflow-hidden border border-[#252D3A]">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover"
          />
          {status !== 'streaming' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0D1117]/90">
              <Camera className="h-10 w-10 text-amber-400 mb-3" />
              <p className="text-sm font-semibold">Camera Stopped ({routeLabel})</p>
              <p className="text-xs text-slate-400 mt-1">
                ফোনটি অনুভূমিক (16:9 Landscape) রাখুন এবং নিচে Start Camera চাপুন।
              </p>
            </div>
          )}
        </div>

        {/* Network Connection Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#12161C] border border-[#222A36] rounded-lg px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Wifi
              className={`h-3.5 w-3.5 ${
                networkInfo.health === 'good'
                  ? 'text-emerald-400'
                  : networkInfo.health === 'fair'
                    ? 'text-amber-400'
                    : 'text-red-400'
              }`}
            />
            <span>Network: {networkInfo.health.toUpperCase()}</span>
          </span>
          <span className="font-mono text-slate-400">
            {networkInfo.actualRes ? `${networkInfo.actualRes} · ${networkInfo.actualFps}fps · ` : ''}
            RTT {networkInfo.rttMs}ms · Loss {networkInfo.packetLossPct}%
          </span>
        </div>

        {capabilityNote && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
            {capabilityNote}
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg bg-red-500/15 border border-red-500/40 p-3 text-xs text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
            <p>{errorMsg}</p>
          </div>
        )}

        {/* Primary Controls */}
        <div className="grid grid-cols-2 gap-2.5">
          {status === 'streaming' ? (
            <button
              type="button"
              onClick={stopCamera}
              className="flex items-center justify-center gap-2 py-3.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Stop Camera</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!token}
              onClick={() => void startCamera()}
              className="flex items-center justify-center gap-2 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0E11] text-sm font-semibold"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>Start Camera</span>
            </button>
          )}
          <button
            type="button"
            onClick={flipCamera}
            className="flex items-center justify-center gap-2 py-3.5 rounded-lg bg-[#181E27] hover:bg-[#232C3A] text-slate-100 text-sm font-medium"
          >
            <Repeat className="h-4 w-4" />
            <span>{facingMode === 'environment' ? 'Back Cam' : 'Front Cam'}</span>
          </button>
        </div>

        {/* Name & Quality */}
        <div className="bg-[#12161C] border border-[#222A36] rounded-lg p-3.5 space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-slate-400">Camera Name</span>
            <input
              type="text"
              value={cameraName}
              onChange={(e) => setCameraName(e.target.value)}
              onBlur={() =>
                socketRef.current?.emit('camera:meta', { name: cameraName, facingMode })
              }
              className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-slate-100"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400 block">Video Quality</span>
              <select
                value={quality.resolution}
                onChange={(e) => {
                  const next = {
                    ...quality,
                    mode: 'manual' as const,
                    resolution: e.target.value as CameraQualityPreset,
                  };
                  setQuality(next);
                  if (status === 'streaming') void startCamera(facingMode, next);
                }}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-2.5 py-2 text-slate-100 font-mono"
              >
                <option value="480p">480p</option>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400 block">Frame Rate</span>
              <select
                value={quality.fps}
                onChange={(e) => {
                  const next = {
                    ...quality,
                    mode: 'manual' as const,
                    fps: Number(e.target.value) as CameraFpsOption,
                  };
                  setQuality(next);
                  if (status === 'streaming') void startCamera(facingMode, next);
                }}
                className="w-full bg-[#0B0E11] border border-[#2A3342] rounded-md px-2.5 py-2 text-slate-100 font-mono"
              >
                <option value={15}>15 FPS (Low CPU)</option>
                <option value={24}>24 FPS</option>
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={() => void sendOffer()}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-md bg-[#181E27] hover:bg-[#232C3A] text-slate-200 font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reconnect Stream</span>
          </button>
        </div>

        {/* Important Mobile Limitation Notice */}
        <p className="text-[11px] text-slate-400 leading-relaxed bg-[#12161C] border border-[#222A36] rounded-lg p-3">
          <strong className="text-amber-300">গুরুত্বপূর্ণ নির্দেশনা:</strong> ফোনের Screen Lock হলে বা Browser Background-এ গেলে ক্যামেরা বন্ধ হয়ে যেতে পারে। লাইভ চলাকালীন এই পেজটি খোলা রাখুন এবং ফোন চার্জারে যুক্ত রাখুন।
          {wakeLockActive ? ' (Screen Wake Lock চালু আছে।)' : ''}
        </p>
      </main>
    </div>
  );
};
