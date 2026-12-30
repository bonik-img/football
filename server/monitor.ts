import { spawn } from 'child_process';
import os from 'os';
import type { SystemMetrics } from '../shared/types';
import { ffmpegEngine } from './ffmpeg';
import { getStudioState } from './storage';

let prevCpuTimes = snapshotCpuTimes();
let gpuCache: { utilization: number | null; name: string | null; checkedAt: number; unavailable: boolean } = {
  utilization: null,
  name: null,
  checkedAt: 0,
  unavailable: false,
};
let gpuProbeInFlight = false;

function snapshotCpuTimes(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user +
      cpu.times.nice +
      cpu.times.sys +
      cpu.times.idle +
      cpu.times.irq;
  }
  return { idle, total };
}

function measureCpuUsagePct(): number {
  const current = snapshotCpuTimes();
  const deltaIdle = current.idle - prevCpuTimes.idle;
  const deltaTotal = current.total - prevCpuTimes.total;
  prevCpuTimes = current;
  if (deltaTotal <= 0) return 0;
  const usage = ((deltaTotal - deltaIdle) / deltaTotal) * 100;
  return Math.max(0, Math.min(100, Math.round(usage * 10) / 10));
}

/**
 * Probes REAL NVIDIA GPU utilization via nvidia-smi when available.
 * If nvidia-smi is absent or fails, marks unavailable and returns null (NEVER fakes values).
 */
function refreshGpuTelemetryIfDue(): void {
  const now = Date.now();
  if (gpuProbeInFlight) return;
  if (gpuCache.unavailable && now - gpuCache.checkedAt < 120_000) return;
  if (now - gpuCache.checkedAt < 5_000) return;

  gpuProbeInFlight = true;
  try {
    const proc = spawn(
      'nvidia-smi',
      ['--query-gpu=name,utilization.gpu', '--format=csv,noheader,nounits'],
      { shell: false },
    );
    let stdout = '';
    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    proc.on('error', () => {
      gpuCache = { utilization: null, name: null, checkedAt: Date.now(), unavailable: true };
      gpuProbeInFlight = false;
    });
    proc.on('close', (code) => {
      if (code === 0 && stdout.trim()) {
        const line = stdout.trim().split('\n')[0];
        const [rawName, rawUtil] = line.split(',').map((s) => s.trim());
        const util = Number(rawUtil);
        gpuCache = {
          utilization: Number.isFinite(util) ? Math.max(0, Math.min(100, util)) : null,
          name: rawName || null,
          checkedAt: Date.now(),
          unavailable: false,
        };
      } else {
        gpuCache = { utilization: null, name: null, checkedAt: Date.now(), unavailable: true };
      }
      gpuProbeInFlight = false;
    });
  } catch {
    gpuCache = { utilization: null, name: null, checkedAt: Date.now(), unavailable: true };
    gpuProbeInFlight = false;
  }
}

export function collectSystemMetrics(): SystemMetrics {
  refreshGpuTelemetryIfDue();

  const state = getStudioState();
  const stream = ffmpegEngine.getStatus();
  const cpuUsagePct = measureCpuUsagePct();
  const ramTotalBytes = os.totalmem();
  const ramFreeBytes = os.freemem();
  const ramUsedBytes = ramTotalBytes - ramFreeBytes;
  const ramTotalMb = Math.round(ramTotalBytes / (1024 * 1024));
  const ramUsedMb = Math.round(ramUsedBytes / (1024 * 1024));
  const ramUsagePct =
    ramTotalBytes > 0 ? Math.round((ramUsedBytes / ramTotalBytes) * 1000) / 10 : 0;

  const connectedPhones = state.cameras.filter((c) => c.status === 'connected').length;
  const activeCameras = connectedPhones;

  const warnings: string[] = [];
  if (cpuUsagePct >= 85) {
    warnings.push(
      'CPU usage is high. Turn on Low Resource Mode or switch output to 1280×720.',
    );
  }
  if (ramUsagePct >= 88) {
    warnings.push('Memory usage is high. Disconnect unused cameras to maintain stability.');
  }
  if (stream.status === 'live' && stream.droppedFrames > 25) {
    warnings.push('Dropped frames detected. Lower stream bitrate or verify upload speed.');
  }
  if (!stream.ffmpegAvailable) {
    warnings.push('FFmpeg was not detected on PATH. Live RTMPS output requires FFmpeg.');
  }

  let networkStatus: SystemMetrics['networkStatus'] = 'online';
  if (stream.status === 'error') {
    networkStatus = 'offline';
  } else if (stream.status === 'live' && stream.droppedFrames > 25) {
    networkStatus = 'degraded';
  }

  const encodingStatus = !stream.ffmpegAvailable
    ? 'FFmpeg Missing'
    : stream.status === 'live'
      ? `Encoding (${stream.encoderUsed || 'libx264'})`
      : stream.status === 'connecting'
        ? 'Connecting'
        : stream.status === 'error'
          ? 'Error'
          : 'Standby';

  return {
    cpuUsagePct,
    ramUsedMb,
    ramTotalMb,
    ramUsagePct,
    gpuUsagePct: gpuCache.utilization,
    gpuName: gpuCache.name,
    activeCameras,
    connectedPhones,
    streamStatus: stream.status,
    streamingFps: stream.fps,
    outputResolution: state.resolution,
    encodingStatus,
    networkStatus,
    bitrateKbps: stream.bitrateKbps,
    droppedFrames: stream.droppedFrames,
    streamDurationSec: stream.durationSec,
    timestamp: new Date().toISOString(),
    warnings,
  };
}
