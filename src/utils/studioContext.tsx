import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AdDisplayMode,
  CameraQualitySettings,
  CameraSlotId,
  NavSection,
  SceneConfig,
  StreamRuntimeStatus,
  StudioState,
  SystemInfo,
  SystemMetrics,
} from '../../shared/types';
import { createInitialStudioState } from '../../shared/presets';
import { computeMatchClockSeconds } from '../../shared/studioLogic';
import {
  studioApi,
  type ScoreMutationPayload,
  type ScoreboardMutationResponse,
  type TimerMutationPayload,
} from './api';
import { studioAudioMixer } from './audioMixer';

interface StudioContextValue {
  state: StudioState;
  loading: boolean;
  connectedSocket: boolean;
  activeNav: NavSection;
  setActiveNav: (nav: NavSection) => void;
  systemInfo: SystemInfo | null;
  metrics: SystemMetrics | null;
  streamStatus: StreamRuntimeStatus;
  audioLevel: number;
  toast: { message: string; type: 'info' | 'success' | 'error' } | null;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  cameraVideoEls: React.MutableRefObject<Map<string, HTMLVideoElement>>;
  programCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  videoAdElRef: React.MutableRefObject<HTMLVideoElement | null>;
  serverTimeOffsetRef: React.MutableRefObject<number>;
  getMatchClockSeconds: () => number;
  mutateScore: (payload: ScoreMutationPayload) => Promise<ScoreboardMutationResponse>;
  mutateMatchTimer: (payload: TimerMutationPayload) => Promise<ScoreboardMutationResponse>;
  patchStudio: (partial: Partial<StudioState>) => Promise<void>;
  refreshState: () => Promise<void>;
  takePreviewToProgram: () => Promise<void>;
  switchScene: (sceneId: string, target?: 'preview' | 'program') => Promise<void>;
  playVideoAd: (videoId: string) => Promise<void>;
  pauseVideoAd: () => Promise<void>;
  stopVideoAd: () => Promise<void>;
  setAdMode: (mode: AdDisplayMode) => Promise<void>;
  toggleLowResourceMode: () => Promise<void>;
  togglePreviewPaused: () => Promise<void>;
  sendCameraQuality: (cameraId: CameraSlotId, quality: CameraQualitySettings) => void;
  sendCameraCommand: (cameraId: CameraSlotId, command: 'reconnect' | 'disconnect') => void;
  startLiveBroadcast: () => Promise<void>;
  stopLiveBroadcast: () => Promise<void>;
}

const DEFAULT_STREAM_STATUS: StreamRuntimeStatus = {
  status: 'offline',
  errorMessage: null,
  errorMessageBn: null,
  encoderUsed: null,
  fps: 0,
  bitrateKbps: 0,
  droppedFrames: 0,
  framesEncoded: 0,
  durationSec: 0,
  startedAt: null,
  ffmpegAvailable: false,
};

const StudioContext = createContext<StudioContextValue | null>(null);

export const StudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<StudioState>(createInitialStudioState);
  const [loading, setLoading] = useState(true);
  const [connectedSocket, setConnectedSocket] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [streamStatus, setStreamStatus] =
    useState<StreamRuntimeStatus>(DEFAULT_STREAM_STATUS);
  const [audioLevel, setAudioLevel] = useState(0);
  const [toast, setToast] = useState<{
    message: string;
    type: 'info' | 'success' | 'error';
  } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const cameraStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const cameraVideoEls = useRef<Map<string, HTMLVideoElement>>(new Map());
  const programCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoAdElRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverTimeOffsetRef = useRef<number>(0);
  const stateRef = useRef<StudioState>(state);
  stateRef.current = state;

  const showToast = useCallback(
    (message: string, type: 'info' | 'success' | 'error' = 'info') => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ message, type });
      toastTimerRef.current = setTimeout(() => setToast(null), 4200);
    },
    [],
  );

  const cleanupCameraPeer = useCallback((cameraId: string) => {
    const pc = peerConnectionsRef.current.get(cameraId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.close();
      peerConnectionsRef.current.delete(cameraId);
    }
    const stream = cameraStreamsRef.current.get(cameraId);
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      cameraStreamsRef.current.delete(cameraId);
    }
    const vid = cameraVideoEls.current.get(cameraId);
    if (vid) {
      try {
        vid.pause();
        vid.srcObject = null;
        vid.removeAttribute('src');
        vid.load(); // Explicitly release decoder buffer memory on 4GB PCs
      } catch {
        // Ignore
      }
      cameraVideoEls.current.delete(cameraId);
    }
    studioAudioMixer.syncCameraStream(cameraId, null, false, 0);
  }, []);

  const refreshState = useCallback(async () => {
    const fresh = await studioApi.getState();
    setState(fresh);
  }, []);

  const patchStudio = useCallback(
    async (partial: Partial<StudioState>) => {
      setState((prev) => ({ ...prev, ...partial }));
      try {
        const updated = await studioApi.patchState(partial);
        setState(updated);
      } catch (err) {
        showToast((err as Error).message, 'error');
        await refreshState();
      }
    },
    [refreshState, showToast],
  );

  const getMatchClockSeconds = useCallback(() => {
    return computeMatchClockSeconds(
      stateRef.current.scoreboard.clock,
      Date.now() + serverTimeOffsetRef.current,
    );
  }, []);

  const mutateScore = useCallback(
    async (payload: ScoreMutationPayload): Promise<ScoreboardMutationResponse> => {
      const res = await studioApi.mutateScore(payload);
      if (typeof res.serverTimeMs === 'number') {
        serverTimeOffsetRef.current = res.serverTimeMs - Date.now();
      }
      setState((prev) => ({ ...prev, scoreboard: res.scoreboard }));
      return res;
    },
    [],
  );

  const mutateMatchTimer = useCallback(
    async (payload: TimerMutationPayload): Promise<ScoreboardMutationResponse> => {
      const res = await studioApi.mutateMatchTimer(payload);
      if (typeof res.serverTimeMs === 'number') {
        serverTimeOffsetRef.current = res.serverTimeMs - Date.now();
      }
      setState((prev) => ({ ...prev, scoreboard: res.scoreboard }));
      return res;
    },
    [],
  );

  // Stop MediaRecorder pipeline when stream stops or disconnects
  const stopMediaRecorder = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec) {
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        // Ignore already stopped recorder
      }
      mediaRecorderRef.current = null;
    }
  }, []);

  // Connect Socket.IO and set up WebRTC signaling receiver for multi-phone cameras
  useEffect(() => {
    let mounted = true;

    Promise.all([
      studioApi.getState(),
      studioApi.getSystemInfo(),
      studioApi.getStreamStatus(),
      studioApi.getMetrics(),
      studioApi.getHealth(),
    ])
      .then(([initialState, info, status, initialMetrics, health]) => {
        if (!mounted) return;
        if (typeof health.serverTimeMs === 'number') {
          serverTimeOffsetRef.current = health.serverTimeMs - Date.now();
        }
        setState(initialState);
        setSystemInfo(info);
        setStreamStatus(status);
        setMetrics(initialMetrics);
      })
      .catch((err) => {
        if (mounted) showToast((err as Error).message, 'error');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const socket = io({ query: { role: 'studio' }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('connect', () => setConnectedSocket(true));
    socket.on('disconnect', () => setConnectedSocket(false));

    socket.on('server:time', ({ serverTimeMs }: { serverTimeMs: number }) => {
      if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs)) {
        serverTimeOffsetRef.current = serverTimeMs - Date.now();
      }
    });

    socket.on('studio:state', (nextState: StudioState) => {
      setState(nextState);
    });

    socket.on('stream:status', (status: StreamRuntimeStatus) => {
      setStreamStatus(status);
      if (status.status === 'offline' || status.status === 'error') {
        stopMediaRecorder();
      }
    });

    socket.on('system:metrics', (m: SystemMetrics) => {
      setMetrics(m);
    });

    socket.on(
      'stream:bitrate-advice',
      ({ bitrateKbps }: { bitrateKbps: number; droppedDelta: number }) => {
        showToast(
          `Weak network detected — bitrate auto-adjusted to ${bitrateKbps} kbps (resolution unchanged)`,
          'info',
        );
      },
    );

    socket.on('camera:joined', ({ cameraId }: { cameraId: string }) => {
      showToast('Phone camera connected', 'success');
      socket.emit('camera:request-offer', { cameraId });
    });

    socket.on('camera:disconnected', ({ cameraId }: { cameraId: string }) => {
      cleanupCameraPeer(cameraId);
      showToast('Phone camera disconnected — switched to fallback if active', 'info');
    });

    socket.on(
      'webrtc:offer',
      async ({ cameraId, sdp }: { cameraId: string; sdp: RTCSessionDescriptionInit }) => {
        try {
          cleanupCameraPeer(cameraId);
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
          });
          peerConnectionsRef.current.set(cameraId, pc);

          pc.onicecandidate = (event) => {
            if (event.candidate) {
              socket.emit('webrtc:ice-candidate', { cameraId, candidate: event.candidate });
            }
          };

          pc.ontrack = (event) => {
            const stream = event.streams[0] || new MediaStream([event.track]);
            cameraStreamsRef.current.set(cameraId, stream);
            let video = cameraVideoEls.current.get(cameraId);
            if (!video) {
              video = document.createElement('video');
              video.autoplay = true;
              video.muted = true; // Audio routed through Web Audio mixer
              video.playsInline = true;
              cameraVideoEls.current.set(cameraId, video);
            }
            video.srcObject = stream;
            void video.play().catch(() => {});

            const cam = stateRef.current.cameras.find((c) => c.id === cameraId);
            studioAudioMixer.syncCameraStream(
              cameraId,
              stream,
              Boolean(cam?.audioEnabled),
              cam?.volume ?? 80,
            );
          };

          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('webrtc:answer', { cameraId, sdp: answer });
        } catch (err) {
          console.error('WebRTC offer handling failed:', err);
        }
      },
    );

    socket.on(
      'webrtc:ice-candidate',
      async ({
        cameraId,
        candidate,
      }: {
        cameraId: string;
        candidate: RTCIceCandidateInit;
      }) => {
        const pc = peerConnectionsRef.current.get(cameraId);
        if (pc && candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // Ignore late ICE candidates
          }
        }
      },
    );

    return () => {
      mounted = false;
      stopMediaRecorder();
      peerConnectionsRef.current.forEach((_, camId) => cleanupCameraPeer(camId));
      socket.disconnect();
    };
  }, [cleanupCameraPeer, showToast, stopMediaRecorder]);

  // Audio level meter loop — heavily throttled in Low Resource Mode to reduce React re-renders
  useEffect(() => {
    const intervalMs = state.lowResourceMode ? 650 : 180;
    const levelTimer = setInterval(() => {
      const next = studioAudioMixer.getLevel();
      setAudioLevel((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    }, intervalMs);
    return () => clearInterval(levelTimer);
  }, [state.lowResourceMode]);

  // Keep camera audio gain synced with studio state
  useEffect(() => {
    const audio = state.streamSettings.audio;
    studioAudioMixer.setMaster(audio.masterVolume, audio.masterMuted, audio.monitorEnabled);
    state.cameras.forEach((cam) => {
      const stream = cameraStreamsRef.current.get(cam.id) || null;
      const shouldEnable =
        cam.audioEnabled &&
        (audio.sourceMode === 'mixed' || audio.sourceMode === 'camera-only');
      studioAudioMixer.syncCameraStream(cam.id, stream, shouldEnable, cam.volume);
    });
  }, [state.cameras, state.streamSettings.audio]);

  const takePreviewToProgram = useCallback(async () => {
    const previewScene = state.scenes.find((s) => s.id === state.previewSceneId);
    await patchStudio({
      programCameraId: state.previewCameraId,
      programSceneId: state.previewSceneId,
      adMode: previewScene ? previewScene.adMode : state.adMode,
    });
    showToast('Switched Preview to Program Output', 'success');
  }, [patchStudio, showToast, state.adMode, state.previewCameraId, state.previewSceneId, state.scenes]);

  const switchScene = useCallback(
    async (sceneId: string, target: 'preview' | 'program' = 'program') => {
      const scene: SceneConfig | undefined = state.scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      if (target === 'preview') {
        await patchStudio({
          previewSceneId: scene.id,
          previewCameraId: scene.cameraId ?? state.previewCameraId,
        });
      } else {
        await patchStudio({
          programSceneId: scene.id,
          previewSceneId: scene.id,
          programCameraId: scene.cameraId ?? state.programCameraId,
          adMode: scene.adMode,
          activeLayoutId: scene.layoutId || state.activeLayoutId,
          scoreboard: { ...state.scoreboard, enabled: scene.showScoreboard },
          logo: { ...state.logo, enabled: scene.showLogo },
          ticker: { ...state.ticker, enabled: scene.showTicker },
        });
        showToast(`Active scene: ${scene.name}`, 'info');
      }
    },
    [patchStudio, showToast, state],
  );

  const playVideoAd = useCallback(
    async (videoId: string) => {
      const ad = state.videoAds.find((v) => v.id === videoId);
      if (!ad) return;
      const previousSceneId =
        state.videoPlayback.status === 'stopped'
          ? state.programSceneId
          : state.videoPlayback.previousSceneId || state.programSceneId;

      await patchStudio({
        programSceneId: 'scene-video-ad',
        videoPlayback: {
          activeVideoId: ad.id,
          status: 'playing',
          previousSceneId,
          currentTimeSec: 0,
          durationSec: ad.durationSec,
        },
      });
      if (videoAdElRef.current) {
        videoAdElRef.current.src = ad.url;
        videoAdElRef.current.currentTime = 0;
        void videoAdElRef.current.play().catch(() => {});
      }
      showToast(`Playing full-screen ad: ${ad.name}`, 'info');
    },
    [patchStudio, showToast, state.programSceneId, state.videoAds, state.videoPlayback],
  );

  const pauseVideoAd = useCallback(async () => {
    const nextStatus =
      state.videoPlayback.status === 'paused' ? 'playing' : 'paused';
    if (videoAdElRef.current) {
      if (nextStatus === 'paused') videoAdElRef.current.pause();
      else void videoAdElRef.current.play().catch(() => {});
    }
    await patchStudio({
      videoPlayback: { ...state.videoPlayback, status: nextStatus },
    });
  }, [patchStudio, state.videoPlayback]);

  const stopVideoAd = useCallback(async () => {
    if (videoAdElRef.current) {
      videoAdElRef.current.pause();
      videoAdElRef.current.currentTime = 0;
    }
    const restoreSceneId = state.videoPlayback.previousSceneId || 'scene-main';
    const restoreScene = state.scenes.find((s) => s.id === restoreSceneId);
    await patchStudio({
      programSceneId: restoreSceneId,
      adMode: restoreScene?.adMode || 'hidden',
      videoPlayback: {
        activeVideoId: null,
        status: 'stopped',
        previousSceneId: null,
        currentTimeSec: 0,
        durationSec: 0,
      },
    });
    showToast('Video ad ended — previous live scene restored', 'success');
  }, [patchStudio, showToast, state.scenes, state.videoPlayback.previousSceneId]);

  const setAdMode = useCallback(
    async (mode: AdDisplayMode) => {
      await patchStudio({ adMode: mode });
    },
    [patchStudio],
  );

  const toggleLowResourceMode = useCallback(async () => {
    const next = !stateRef.current.lowResourceMode;
    await patchStudio({ lowResourceMode: next });
    showToast(
      next
        ? 'Low Resource Mode ON — preview & polling lowered (live output unchanged)'
        : 'Low Resource Mode OFF — normal studio preview restored',
      'info',
    );
  }, [patchStudio, showToast]);

  const togglePreviewPaused = useCallback(async () => {
    const next = !stateRef.current.previewPaused;
    await patchStudio({ previewPaused: next });
  }, [patchStudio]);

  const sendCameraQuality = useCallback(
    (cameraId: CameraSlotId, quality: CameraQualitySettings) => {
      socketRef.current?.emit('camera:set-quality', { cameraId, quality });
    },
    [],
  );

  const sendCameraCommand = useCallback(
    (cameraId: CameraSlotId, command: 'reconnect' | 'disconnect') => {
      socketRef.current?.emit('camera:command', { cameraId, command });
      if (command === 'disconnect') {
        cleanupCameraPeer(cameraId);
      }
    },
    [cleanupCameraPeer],
  );

  const startLiveBroadcast = useCallback(async () => {
    const res = await studioApi.startStream();
    if (!res.ok) {
      showToast(res.errorBn || res.error || 'Could not start live stream', 'error');
      return;
    }
    setStreamStatus(res.status);
    showToast('Connecting to Facebook RTMPS server...', 'info');

    // Pipe real Program Canvas video + Mixed Web Audio into FFmpeg via Socket.IO
    const canvas = programCanvasRef.current;
    const socket = socketRef.current;
    if (canvas && socket && typeof MediaRecorder !== 'undefined') {
      try {
        const videoStream = canvas.captureStream(state.streamSettings.fps);
        const mixedAudio = studioAudioMixer.getMixedStream();
        const combined = new MediaStream([
          ...videoStream.getVideoTracks(),
          ...mixedAudio.getAudioTracks(),
        ]);
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : 'video/webm';
        const recorder = new MediaRecorder(combined, {
          mimeType,
          videoBitsPerSecond: state.streamSettings.videoBitrateKbps * 1000,
          audioBitsPerSecond: state.streamSettings.audioBitrateKbps * 1000,
        });
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0 && socket.connected) {
            void ev.data.arrayBuffer().then((buf) => {
              socket.emit('stream:chunk', buf);
            });
          }
        };
        recorder.start(250);
        mediaRecorderRef.current = recorder;
      } catch (err) {
        console.error('Canvas MediaRecorder error:', err);
        showToast('Could not capture browser canvas stream for FFmpeg.', 'error');
      }
    }
  }, [showToast, state.streamSettings.audioBitrateKbps, state.streamSettings.fps, state.streamSettings.videoBitrateKbps]);

  const stopLiveBroadcast = useCallback(async () => {
    stopMediaRecorder();
    try {
      const res = await studioApi.stopStream();
      setStreamStatus(res.status);
      showToast('Live stream stopped', 'info');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  }, [showToast, stopMediaRecorder]);

  return (
    <StudioContext.Provider
      value={{
        state,
        loading,
        connectedSocket,
        activeNav,
        setActiveNav,
        systemInfo,
        metrics,
        streamStatus,
        audioLevel,
        toast,
        showToast,
        cameraVideoEls,
        programCanvasRef,
        videoAdElRef,
        serverTimeOffsetRef,
        getMatchClockSeconds,
        mutateScore,
        mutateMatchTimer,
        patchStudio,
        refreshState,
        takePreviewToProgram,
        switchScene,
        playVideoAd,
        pauseVideoAd,
        stopVideoAd,
        setAdMode,
        toggleLowResourceMode,
        togglePreviewPaused,
        sendCameraQuality,
        sendCameraCommand,
        startLiveBroadcast,
        stopLiveBroadcast,
      }}
    >
      {/* Hidden shared HTMLVideoElement driving active full-screen Video Advertisement */}
      <video
        ref={videoAdElRef}
        className="hidden"
        playsInline
        crossOrigin="anonymous"
        onEnded={() => {
          void stopVideoAd();
        }}
      />
      {children}
    </StudioContext.Provider>
  );
};

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used inside StudioProvider');
  return ctx;
}
