import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import type {
  CameraNetworkStats,
  CameraQualitySettings,
  CameraSlotId,
} from '../shared/types';
import { computeAutoBitrateStepDown, isValidCameraSlot } from '../shared/studioLogic';
import { ffmpegEngine } from './ffmpeg';
import { collectSystemMetrics } from './monitor';
import {
  findCameraBySlotAndToken,
  getStudioState,
  updateStudioState,
} from './storage';

const cameraSockets = new Map<CameraSlotId, Socket>();
let ioRef: SocketIOServer | null = null;
let metricsTick = 0;
let lastCheckedDroppedFrames = 0;

export function getIO(): SocketIOServer | null {
  return ioRef;
}

export function disconnectCameraSocket(slotId: CameraSlotId, reason?: string): void {
  const existing = cameraSockets.get(slotId);
  if (existing) {
    existing.emit('camera:remote-disconnect', { reason });
    existing.disconnect(true);
    cameraSockets.delete(slotId);
  }
}

export function broadcastStudioState(): void {
  if (!ioRef) return;
  ioRef.to('studio').emit('studio:state', getStudioState());
}

export function attachSignalingServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    maxHttpBufferSize: 10 * 1024 * 1024,
  });
  ioRef = io;

  ffmpegEngine.on('status', (status) => {
    io.to('studio').emit('stream:status', status);
  });

  // Adaptive telemetry cadence: every 2s normally, every 6s in Low Resource Mode
  const metricsInterval = setInterval(() => {
    metricsTick += 1;
    const room = io.sockets.adapter.rooms.get('studio');
    if (!room || room.size === 0) return;
    const st = getStudioState();
    if (st.lowResourceMode && metricsTick % 3 !== 0) return;
    const metrics = collectSystemMetrics();
    io.to('studio').emit('system:metrics', metrics);

    // Automatic weak-network bitrate protection — NEVER alters Final Stream Resolution!
    if (metrics.streamStatus === 'live') {
      const delta = metrics.droppedFrames - lastCheckedDroppedFrames;
      lastCheckedDroppedFrames = metrics.droppedFrames;
      const suggested = computeAutoBitrateStepDown(st.streamSettings.videoBitrateKbps, delta);
      if (suggested !== null) {
        updateStudioState((s) => {
          s.streamSettings.videoBitrateKbps = suggested;
        });
        io.to('studio').emit('stream:bitrate-advice', {
          bitrateKbps: suggested,
          droppedDelta: delta,
        });
        broadcastStudioState();
      }
    } else {
      lastCheckedDroppedFrames = 0;
    }
  }, 2000);
  metricsInterval.unref();

  io.on('connection', (socket) => {
    const role = String(socket.handshake.query.role || 'studio');
    const slotParam = String(socket.handshake.query.slot || '').toLowerCase();
    const token = String(socket.handshake.query.token || '');

    if (role === 'camera') {
      if (!isValidCameraSlot(slotParam)) {
        socket.emit('camera:error', {
          code: 'INVALID_SLOT',
          message: 'Invalid camera route. Use /cam1 through /cam6.',
          messageBn: 'অবৈধ ক্যামেরা রুট। শুধুমাত্র /cam1 থেকে /cam6 ব্যবহার করুন।',
        });
        socket.disconnect(true);
        return;
      }

      // Strictly enforce per-slot session token isolation (cannot reuse another camera's token!)
      const camera = findCameraBySlotAndToken(slotParam, token);
      if (!camera) {
        socket.emit('camera:error', {
          code: 'INVALID_TOKEN',
          message: `Invalid or mismatched session token for /${slotParam}.`,
          messageBn: `/${slotParam}-এর জন্য অবৈধ বা ভুল সেশন টোকেন। অন্য ক্যামেরার টোকেন ব্যবহার করা যাবে না — Dashboard থেকে সঠিক QR Code স্ক্যান করুন।`,
        });
        socket.disconnect(true);
        return;
      }

      const cameraId: CameraSlotId = camera.id;
      const existing = cameraSockets.get(cameraId);
      if (existing && existing.id !== socket.id) {
        existing.disconnect(true);
      }
      cameraSockets.set(cameraId, socket);
      socket.join(`camera:${cameraId}`);

      updateStudioState((state) => {
        const target = state.cameras.find((c) => c.id === cameraId);
        if (target) {
          target.status = 'connected';
          target.lastSeenAt = new Date().toISOString();
          target.stats.health = 'good';
        }
      });

      socket.emit('camera:ready', {
        camera: getStudioState().cameras.find((c) => c.id === cameraId),
      });
      io.to('studio').emit('camera:joined', { cameraId });
      broadcastStudioState();

      socket.on('webrtc:offer', (payload: { sdp: unknown }) => {
        io.to('studio').emit('webrtc:offer', { cameraId, sdp: payload.sdp });
      });

      socket.on('webrtc:ice-candidate', (payload: { candidate: unknown }) => {
        io.to('studio').emit('webrtc:ice-candidate', {
          from: 'camera',
          cameraId,
          candidate: payload.candidate,
        });
      });

      socket.on(
        'camera:meta',
        (payload: { name?: string; facingMode?: 'user' | 'environment' }) => {
          updateStudioState((state) => {
            const target = state.cameras.find((c) => c.id === cameraId);
            if (!target) return;
            if (typeof payload.name === 'string' && payload.name.trim()) {
              target.name = payload.name.trim().slice(0, 48);
            }
            if (payload.facingMode === 'user' || payload.facingMode === 'environment') {
              target.facingMode = payload.facingMode;
            }
            target.lastSeenAt = new Date().toISOString();
          });
          broadcastStudioState();
        },
      );

      socket.on('camera:stats', (stats: Partial<CameraNetworkStats>) => {
        updateStudioState((state) => {
          const target = state.cameras.find((c) => c.id === cameraId);
          if (!target) return;
          target.lastSeenAt = new Date().toISOString();
          target.stats = {
            ...target.stats,
            bitrateKbps: Number(stats.bitrateKbps ?? target.stats.bitrateKbps),
            packetLossPct: Number(stats.packetLossPct ?? target.stats.packetLossPct),
            rttMs: Number(stats.rttMs ?? target.stats.rttMs),
            actualWidth: Number(stats.actualWidth ?? target.stats.actualWidth),
            actualHeight: Number(stats.actualHeight ?? target.stats.actualHeight),
            actualFps: Number(stats.actualFps ?? target.stats.actualFps),
            health: stats.health || target.stats.health,
            supportedResolutions: stats.supportedResolutions || target.stats.supportedResolutions,
            supportedFps: stats.supportedFps || target.stats.supportedFps,
          };
        });
        io.to('studio').emit('camera:stats', { cameraId, stats });
      });

      socket.on('disconnect', () => {
        if (cameraSockets.get(cameraId)?.id === socket.id) {
          cameraSockets.delete(cameraId);
          updateStudioState((state) => {
            const target = state.cameras.find((c) => c.id === cameraId);
            if (target) {
              target.status = 'disconnected';
              target.stats = {
                ...target.stats,
                health: 'offline',
                bitrateKbps: 0,
                actualFps: 0,
              };
            }
          });
          io.to('studio').emit('camera:disconnected', { cameraId });
          broadcastStudioState();
        }
      });

      return;
    }

    // Studio dashboard control room
    socket.join('studio');
    socket.emit('server:time', { serverTimeMs: Date.now() });
    socket.emit('studio:state', getStudioState());
    socket.emit('stream:status', ffmpegEngine.getStatus());
    socket.emit('system:metrics', collectSystemMetrics());

    socket.on('webrtc:answer', (payload: { cameraId: CameraSlotId; sdp: unknown }) => {
      const target = cameraSockets.get(payload.cameraId);
      if (target) target.emit('webrtc:answer', { sdp: payload.sdp });
    });

    socket.on(
      'webrtc:ice-candidate',
      (payload: { cameraId: CameraSlotId; candidate: unknown }) => {
        const target = cameraSockets.get(payload.cameraId);
        if (target) {
          target.emit('webrtc:ice-candidate', {
            from: 'studio',
            candidate: payload.candidate,
          });
        }
      },
    );

    socket.on('camera:request-offer', (payload: { cameraId: CameraSlotId }) => {
      const target = cameraSockets.get(payload.cameraId);
      if (target) target.emit('camera:request-offer');
    });

    socket.on(
      'camera:set-quality',
      (payload: { cameraId: CameraSlotId; quality: CameraQualitySettings }) => {
        updateStudioState((state) => {
          const cam = state.cameras.find((c) => c.id === payload.cameraId);
          if (cam) cam.quality = payload.quality;
        });
        const target = cameraSockets.get(payload.cameraId);
        if (target) target.emit('camera:apply-quality', payload.quality);
        broadcastStudioState();
      },
    );

    socket.on(
      'camera:command',
      (payload: { cameraId: CameraSlotId; command: 'reconnect' | 'disconnect' }) => {
        if (payload.command === 'reconnect') {
          cameraSockets.get(payload.cameraId)?.emit('camera:request-offer');
        } else if (payload.command === 'disconnect') {
          disconnectCameraSocket(payload.cameraId, 'Disconnected by studio operator');
        }
      },
    );

    // Single live composited canvas stream fed directly into FFmpeg stdin
    socket.on('stream:chunk', (data: ArrayBuffer | Buffer) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      ffmpegEngine.writeVideoChunk(buf);
    });
  });

  return io;
}
