import type {
  AdPlacement,
  CameraFilterSettings,
  CameraFpsOption,
  CameraNetworkStats,
  CameraQualityPreset,
  CameraQualitySettings,
  CameraSlotId,
  MatchClockState,
  OutputResolutionId,
  StreamSettingsPublic,
} from './types';
import { CAMERA_SLOT_IDS, OUTPUT_RESOLUTIONS } from './presets';

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function isValidCameraSlot(id: string): id is CameraSlotId {
  return (CAMERA_SLOT_IDS as string[]).includes(id);
}

export function parseCameraRoute(pathname: string): CameraSlotId | null {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  const match = normalized.match(/^\/(cam[1-6])$/);
  return match ? (match[1] as CameraSlotId) : null;
}

export function getResolutionDimensions(id: OutputResolutionId): {
  width: number;
  height: number;
} {
  const res = OUTPUT_RESOLUTIONS[id] || OUTPUT_RESOLUTIONS['1920x1080'];
  return { width: res.width, height: res.height };
}

/**
 * 16:9 Landscape camera capture dimensions.
 */
export function getQualityDimensions(preset: CameraQualityPreset): {
  width: number;
  height: number;
} {
  switch (preset) {
    case '480p':
      return { width: 854, height: 480 };
    case '720p':
      return { width: 1280, height: 720 };
    case '1080p':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function isIdentityFilter(filter: CameraFilterSettings): boolean {
  return (
    filter.brightness === 100 &&
    filter.contrast === 100 &&
    filter.saturation === 100 &&
    filter.temperature === 0 &&
    filter.hue === 0 &&
    filter.blur === 0 &&
    filter.grayscale === 0 &&
    filter.sharpness === 0
  );
}

/**
 * Builds the exact CSS/Canvas2D filter string for live camera rendering.
 * Used identically by Preview and Program compositor outputs.
 */
export function buildCanvasFilterString(filter: CameraFilterSettings): string {
  const brightness = clamp(filter.brightness, 0, 200);
  const contrast = clamp(filter.contrast + filter.sharpness * 0.16, 0, 240);
  const saturate = clamp(filter.saturation, 0, 200);
  const hue = clamp(filter.hue, -180, 180);
  const blur = clamp(filter.blur, 0, 10);
  const grayscale = clamp(filter.grayscale, 0, 100);

  return [
    `brightness(${brightness}%)`,
    `contrast(${contrast}%)`,
    `saturate(${saturate}%)`,
    `hue-rotate(${hue}deg)`,
    blur > 0 ? `blur(${blur.toFixed(1)}px)` : '',
    grayscale > 0 ? `grayscale(${grayscale}%)` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function getTemperatureOverlay(temperature: number): {
  color: string;
  alpha: number;
} | null {
  const t = clamp(temperature, -50, 50);
  if (Math.abs(t) < 1) return null;
  const alpha = Math.abs(t) / 220;
  return t > 0
    ? { color: '255, 154, 48', alpha }
    : { color: '64, 156, 255', alpha };
}

/**
 * Safe FFmpeg -vf filtergraph for 16:9 landscape output.
 */
export function buildFfmpegVideoFilter(
  filter: CameraFilterSettings,
  width: number,
  height: number,
): string {
  const parts: string[] = [
    `scale=${Math.round(width)}:${Math.round(height)}:force_original_aspect_ratio=increase`,
    `crop=${Math.round(width)}:${Math.round(height)}`,
  ];

  const eqBrightness = clamp((filter.brightness - 100) / 100, -1, 1).toFixed(2);
  const eqContrast = clamp(filter.contrast / 100, 0, 2).toFixed(2);
  const eqSaturation =
    filter.grayscale >= 100
      ? '0.00'
      : clamp(
          (filter.saturation / 100) * (1 - clamp(filter.grayscale, 0, 100) / 100),
          0,
          3,
        ).toFixed(2);

  parts.push(`eq=brightness=${eqBrightness}:contrast=${eqContrast}:saturation=${eqSaturation}`);

  if (Math.abs(filter.hue) >= 1) {
    parts.push(`hue=h=${clamp(filter.hue, -180, 180).toFixed(1)}`);
  }

  if (Math.abs(filter.temperature) >= 2) {
    const shift = clamp(filter.temperature / 160, -0.35, 0.35).toFixed(2);
    parts.push(`colorbalance=rm=${shift}:bm=${(-parseFloat(shift)).toFixed(2)}`);
  }

  if (filter.blur > 0.2) {
    const sigma = clamp(filter.blur * 0.8, 0.2, 8).toFixed(1);
    parts.push(`gblur=sigma=${sigma}`);
  }

  if (filter.sharpness > 5) {
    const amount = clamp(filter.sharpness / 50, 0.1, 2).toFixed(2);
    parts.push(`unsharp=5:5:${amount}:5:5:0.0`);
  }

  parts.push('format=yuv420p');
  return parts.join(',');
}

/**
 * Adaptive quality calculator for AUTO mode based on real WebRTC stats.
 * Gradually lowers bitrate first to preserve stability before stepping down resolution/FPS.
 */
export function computeAdaptiveQuality(
  current: CameraQualitySettings,
  stats: Pick<CameraNetworkStats, 'packetLossPct' | 'rttMs' | 'bitrateKbps'>,
): { next: CameraQualitySettings; reason: string } {
  if (current.mode !== 'auto') {
    return { next: current, reason: 'manual' };
  }

  const resolutions: CameraQualityPreset[] = ['480p', '720p', '1080p'];
  const resIdx = Math.max(0, resolutions.indexOf(current.resolution));
  const fpsOptions: CameraFpsOption[] = [15, 24, 30, 60];
  const fpsIdx = Math.max(0, fpsOptions.indexOf(current.fps));

  const severeCongestion = stats.packetLossPct >= 5 || stats.rttMs >= 260;
  const moderateCongestion = stats.packetLossPct >= 2 || stats.rttMs >= 150;
  const healthy = stats.packetLossPct < 0.8 && stats.rttMs < 75;

  if (severeCongestion) {
    const nextRes = resolutions[Math.max(0, resIdx - 1)];
    const nextFps = fpsOptions[Math.max(0, fpsIdx - 1)];
    const nextBitrate = Math.round(clamp(current.bitrateKbps * 0.72, 600, 6000));
    return {
      next: { ...current, resolution: nextRes, fps: nextFps, bitrateKbps: nextBitrate },
      reason: 'downgrade-severe',
    };
  }

  if (moderateCongestion) {
    const nextBitrate = Math.round(clamp(current.bitrateKbps * 0.84, 700, 6000));
    return {
      next: { ...current, bitrateKbps: nextBitrate },
      reason: 'downgrade-bitrate',
    };
  }

  if (healthy) {
    const nextBitrate = Math.round(clamp(current.bitrateKbps * 1.1, 700, 4500));
    const nextRes =
      current.bitrateKbps >= 2600 && resIdx < resolutions.length - 1
        ? resolutions[resIdx + 1]
        : current.resolution;
    const nextFps =
      nextRes === '1080p' ? 30 : fpsOptions[Math.min(1, Math.max(fpsIdx, 1))];
    return {
      next: { ...current, resolution: nextRes, fps: nextFps, bitrateKbps: nextBitrate },
      reason: 'upgrade',
    };
  }

  return { next: current, reason: 'stable' };
}

export function clampAdPlacement(placement: AdPlacement): AdPlacement {
  const width = clamp(placement.width, 5, 100);
  const height = clamp(placement.height, 5, 100);
  const x = clamp(placement.x, 0, 100 - width);
  const y = clamp(placement.y, 0, 100 - height);

  return {
    ...placement,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    width: Math.round(width * 10) / 10,
    height: Math.round(height * 10) / 10,
    opacity: clamp(placement.opacity, 0, 1),
    borderWidth: clamp(Math.round(placement.borderWidth), 0, 20),
    borderRadius: clamp(Math.round(placement.borderRadius), 0, 80),
  };
}

/**
 * Computes safe 16:9 camera viewport rectangle inside the L-Shape sponsor frame.
 */
export function computeSafeCameraRect(
  canvasWidth: number,
  canvasHeight: number,
  leftAd: AdPlacement,
  bottomAd: AdPlacement,
  morphProgress: number,
): { x: number; y: number; width: number; height: number } {
  const p = clamp(morphProgress, 0, 1);
  const leftInsetPct = leftAd.visible && leftAd.x <= 5 ? leftAd.width : 0;
  const bottomInsetPct =
    bottomAd.visible && bottomAd.y + bottomAd.height >= 95 ? bottomAd.height : 0;

  const targetX = (leftInsetPct / 100) * canvasWidth;
  const targetWidth = canvasWidth - targetX;
  const targetHeight = canvasHeight * (1 - bottomInsetPct / 100);

  return {
    x: targetX * p,
    y: 0,
    width: canvasWidth + (targetWidth - canvasWidth) * p,
    height: canvasHeight + (targetHeight - canvasHeight) * p,
  };
}

export function sanitizeFilename(rawName: string): string {
  const baseOnly = rawName.replace(/\\/g, '/').split('/').pop() || '';
  const cleaned = baseOnly
    .toLowerCase()
    .replace(/\.{2,}/g, '.')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+\./g, '.')
    .replace(/\.+/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned.slice(0, 80) || 'asset';
}

export function maskStreamKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '•'.repeat(trimmed.length);
  return '••••••••' + trimmed.slice(-4);
}

export function redactSecret(text: string, secret: string | null | undefined): string {
  if (!secret || secret.length < 4) return text;
  const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, 'g'), '[REDACTED_STREAM_KEY]');
}

export function validateRtmpsUrl(url: string): { valid: boolean; reason?: string } {
  const trimmed = url.trim();
  if (!trimmed) {
    return { valid: false, reason: 'RTMPS URL is required.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'rtmps:' && parsed.protocol !== 'rtmp:') {
      return { valid: false, reason: 'URL must start with rtmps:// or rtmp://.' };
    }
    if (!parsed.hostname) {
      return { valid: false, reason: 'RTMPS URL hostname is missing.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Invalid RTMPS URL format.' };
  }
}

export function buildRtmpsTargetUrl(baseUrl: string, streamKey: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanKey = streamKey.trim().replace(/^\/+/, '');
  return `${cleanBase}/${cleanKey}`;
}

/**
 * Single FFmpeg Live Encoding Pipeline — strictly 16:9 landscape output.
 * Selects best available hardware H.264 encoder (NVENC / QSV / AMF / VAAPI)
 * or falls back cleanly to low-CPU libx264 veryfast/zerolatency.
 * Zero shell string interpolation.
 */
export function buildFfmpegLiveStreamArgs(params: {
  settings: StreamSettingsPublic;
  targetUrl: string;
  encoder: string;
}): string[] {
  const { width, height } = getResolutionDimensions(params.settings.resolution);
  const fps = params.settings.fps;
  const videoBitrate = `${clamp(params.settings.videoBitrateKbps, 800, 12000)}k`;
  const maxRate = `${Math.round(clamp(params.settings.videoBitrateKbps, 800, 12000) * 1.15)}k`;
  const bufSize = `${Math.round(clamp(params.settings.videoBitrateKbps, 800, 12000) * 2)}k`;
  const audioBitrate = `${clamp(params.settings.audioBitrateKbps, 64, 320)}k`;
  const gop = fps * 2;

  const isNvenc = params.encoder === 'h264_nvenc';
  const isQsv = params.encoder === 'h264_qsv';
  const isAmf = params.encoder === 'h264_amf';
  const isVaapi = params.encoder === 'h264_vaapi';

  const encoderArgs: string[] = isNvenc
    ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-rc', 'cbr', '-bf', '0']
    : isQsv
      ? ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-look_ahead', '0', '-low_power', '1', '-bf', '0']
      : isAmf
        ? ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cbr']
        : isVaapi
          ? ['-c:v', 'h264_vaapi']
          : [
              '-c:v',
              'libx264',
              '-preset',
              'ultrafast',
              '-tune',
              'zerolatency',
              '-threads',
              '2',
              '-bf',
              '0',
            ];

  // Avoid forcing -hwaccel auto on stdin WebM/VP8 pipe (prevents failed HW decode retries on Intel HD iGPUs)
  return [
    '-hide_banner',
    '-loglevel',
    'info',
    '-fflags',
    '+genpts+nobuffer',
    '-i',
    'pipe:0',
    '-vf',
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    '-r',
    String(fps),
    ...encoderArgs,
    '-b:v',
    videoBitrate,
    '-maxrate',
    maxRate,
    '-bufsize',
    bufSize,
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-c:a',
    'aac',
    '-b:a',
    audioBitrate,
    '-ar',
    '44100',
    '-ac',
    '2',
    '-f',
    'flv',
    params.targetUrl,
  ];
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function parseFfmpegProgressLine(line: string): {
  frames?: number;
  fps?: number;
  bitrateKbps?: number;
  droppedFrames?: number;
} | null {
  if (!line.includes('frame=') && !line.includes('fps=')) return null;
  const frameMatch = line.match(/frame=\s*(\d+)/);
  const fpsMatch = line.match(/fps=\s*([\d.]+)/);
  const bitrateMatch = line.match(/bitrate=\s*([\d.]+)kbits\/s/);
  const dropMatch = line.match(/drop=\s*(\d+)/);
  return {
    frames: frameMatch ? Number(frameMatch[1]) : undefined,
    fps: fpsMatch ? Number(fpsMatch[1]) : undefined,
    bitrateKbps: bitrateMatch ? Number(bitrateMatch[1]) : undefined,
    droppedFrames: dropMatch ? Number(dropMatch[1]) : undefined,
  };
}

export function evaluateHardwareWarnings(params: {
  cpuUsagePct: number;
  ramUsagePct: number;
  ramTotalMb: number;
  cpuCores: number;
  resolution: OutputResolutionId;
  fps: number;
  connectedCameras: number;
  droppedFrames: number;
  streamStatus: string;
  ffmpegAvailable: boolean;
  verifiedHardwareEncoders: string[];
}): string[] {
  const warnings: string[] = [];
  const isLowEndHost = params.ramTotalMb <= 6144 || params.cpuCores <= 4;

  if (!params.ffmpegAvailable) {
    warnings.push('FFmpeg was not detected on PATH. Live RTMPS output requires FFmpeg.');
  }

  if (params.cpuUsagePct >= 80) {
    warnings.push(
      'CPU usage is high. Keep Low Resource Mode ON, pause unused Preview, or use 1280×720 30 FPS.',
    );
  }

  if (params.ramUsagePct >= 82) {
    warnings.push(
      `RAM usage is high (${params.ramUsagePct.toFixed(0)}%). Disconnect unused cameras and close extra browser tabs to avoid 4GB memory pressure.`,
    );
  }

  if (isLowEndHost && (params.resolution === '1920x1080' || params.fps >= 60)) {
    warnings.push(
      `1920×1080 / 60 FPS may overload low-end PCs (${Math.round(params.ramTotalMb / 1024)}GB RAM, ${params.cpuCores} threads). Recommended target: 1280×720 at 30 FPS.`,
    );
  }

  if (params.verifiedHardwareEncoders.length === 0 && params.ffmpegAvailable) {
    warnings.push(
      'No verified hardware encoder (Intel Quick Sync / NVENC / AMF) detected. Using libx264 ultrafast CPU fallback.',
    );
  }

  if (isLowEndHost && params.connectedCameras >= 3) {
    warnings.push(
      `${params.connectedCameras} cameras connected on a limited PC. Keep cameras at 480p 15 FPS or disconnect idle slots for stability.`,
    );
  }

  if (params.streamStatus === 'live' && params.droppedFrames > 15) {
    warnings.push(
      `Dropped frames detected (${params.droppedFrames}). Lower stream bitrate or verify upload speed.`,
    );
  }

  return warnings;
}

/**
 * Computes a gentle bitrate step-down on weak network without silently altering Final Stream Resolution.
 */
export function computeAutoBitrateStepDown(
  currentBitrateKbps: number,
  droppedFramesDelta: number,
): number | null {
  if (droppedFramesDelta < 10) return null;
  const minFloor = 1200;
  if (currentBitrateKbps <= minFloor) return null;
  const next = Math.max(minFloor, Math.round((currentBitrateKbps * 0.85) / 100) * 100);
  return next < currentBitrateKbps ? next : null;
}

// ======================== MATCH CLOCK & SCORE LOGIC ========================

export const MAX_SCORE = 999;
export const MAX_CLOCK_SECONDS = 199 * 60 + 59; // 199:59

export function computeMatchClockSeconds(
  clock: MatchClockState,
  nowMs: number = Date.now(),
): number {
  const base = Number.isFinite(clock.baseSeconds) ? Math.max(0, clock.baseSeconds) : 0;
  if (clock.status === 'running' && clock.startedAtMs !== null) {
    const elapsed = Math.max(0, (nowMs - clock.startedAtMs) / 1000);
    return Math.min(MAX_CLOCK_SECONDS, base + elapsed);
  }
  return Math.min(MAX_CLOCK_SECONDS, base);
}

/**
 * Formats match seconds in strict MM:SS broadcast format (e.g., 40:47, 90:00, 105:12).
 */
export function formatMatchClock(seconds: number): string {
  const s = Math.max(0, Math.min(MAX_CLOCK_SECONDS, Math.floor(Number.isFinite(seconds) ? seconds : 0)));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parses MM:SS string (e.g., "45:30", "90:00", "4:5") into integer seconds.
 * Returns null on invalid or negative input.
 */
export function parseMatchTimeInput(raw: string): number | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,3}):([0-5]?\d)$/);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isInteger(mins) || !Number.isInteger(secs) || secs > 59) return null;
  return clamp(mins * 60 + secs, 0, MAX_CLOCK_SECONDS);
}

export type MatchClockAction =
  | { op: 'start'; nowMs?: number }
  | { op: 'pause'; nowMs?: number }
  | { op: 'resume'; nowMs?: number }
  | { op: 'reset'; initialSeconds?: number }
  | { op: 'set'; seconds: number; nowMs?: number; setAsInitial?: boolean };

export function transitionMatchClock(
  clock: MatchClockState,
  action: MatchClockAction,
): MatchClockState {
  const nowMs = action.op === 'reset' ? Date.now() : (action.nowMs ?? Date.now());
  switch (action.op) {
    case 'start':
    case 'resume': {
      if (clock.status === 'running' && clock.startedAtMs !== null) {
        return clock;
      }
      return {
        ...clock,
        status: 'running',
        baseSeconds: Math.max(0, clock.baseSeconds),
        startedAtMs: nowMs,
      };
    }
    case 'pause': {
      const currentSec = computeMatchClockSeconds(clock, nowMs);
      return {
        ...clock,
        status: 'paused',
        baseSeconds: Math.floor(currentSec),
        startedAtMs: null,
      };
    }
    case 'reset': {
      const init =
        typeof action.initialSeconds === 'number' && Number.isFinite(action.initialSeconds)
          ? clamp(Math.floor(action.initialSeconds), 0, MAX_CLOCK_SECONDS)
          : clamp(Math.floor(clock.initialSeconds || 0), 0, MAX_CLOCK_SECONDS);
      return {
        status: 'paused',
        baseSeconds: init,
        startedAtMs: null,
        initialSeconds: init,
      };
    }
    case 'set': {
      const target = clamp(Math.floor(action.seconds), 0, MAX_CLOCK_SECONDS);
      return {
        status: clock.status,
        baseSeconds: target,
        startedAtMs: clock.status === 'running' ? nowMs : null,
        initialSeconds: action.setAsInitial ? target : clock.initialSeconds,
      };
    }
  }
}

export type ScoreMutation =
  | { op: 'add'; side: 'home' | 'away'; amount: number }
  | { op: 'subtract'; side: 'home' | 'away'; amount: number }
  | { op: 'set'; homeScore: number; awayScore: number }
  | { op: 'reset' };

export function applyScoreMutation(
  current: { homeScore: number; awayScore: number },
  mutation: ScoreMutation,
): { ok: true; homeScore: number; awayScore: number } | { ok: false; error: string } {
  const safeHome = Math.max(0, Math.floor(current.homeScore || 0));
  const safeAway = Math.max(0, Math.floor(current.awayScore || 0));

  if (mutation.op === 'reset') {
    return { ok: true, homeScore: 0, awayScore: 0 };
  }

  if (mutation.op === 'set') {
    if (
      !Number.isInteger(mutation.homeScore) ||
      !Number.isInteger(mutation.awayScore) ||
      mutation.homeScore < 0 ||
      mutation.awayScore < 0
    ) {
      return { ok: false, error: 'Scores must be non-negative whole numbers.' };
    }
    return {
      ok: true,
      homeScore: Math.min(MAX_SCORE, mutation.homeScore),
      awayScore: Math.min(MAX_SCORE, mutation.awayScore),
    };
  }

  if (
    !Number.isInteger(mutation.amount) ||
    mutation.amount <= 0 ||
    mutation.amount > MAX_SCORE
  ) {
    return { ok: false, error: 'Goal amount must be a positive whole number.' };
  }

  const delta = mutation.op === 'add' ? mutation.amount : -mutation.amount;
  if (mutation.side === 'home') {
    return {
      ok: true,
      homeScore: clamp(safeHome + delta, 0, MAX_SCORE),
      awayScore: safeAway,
    };
  }
  return {
    ok: true,
    homeScore: safeHome,
    awayScore: clamp(safeAway + delta, 0, MAX_SCORE),
  };
}
