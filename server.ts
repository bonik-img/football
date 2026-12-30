import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import multer from 'multer';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import {
  OUTPUT_RESOLUTIONS,
} from './shared/presets';
import type {
  AdPlacement,
  CameraDevice,
  CameraFilterPreset,
  CameraFilterSettings,
  CameraSlotId,
  LShapeLayout,
  OutputResolutionId,
  SceneConfig,
  StreamSettingsPublic,
  VideoAdItem,
} from './shared/types';
import {
  applyScoreMutation,
  clampAdPlacement,
  isValidCameraSlot,
  maskStreamKey,
  parseMatchTimeInput,
  transitionMatchClock,
  validateRtmpsUrl,
} from './shared/studioLogic';
import {
  CERT_KEY_PATH,
  CERT_PATH,
  MAX_UPLOAD_MB,
  PORT,
  ROOT_DIR,
  UPLOAD_DIRS,
  UPLOADS_DIR,
  ensureRuntimeDirectories,
  getLanIpAddresses,
  hasLocalHttpsCerts,
} from './server/config';
import { ffmpegEngine } from './server/ffmpeg';
import { collectSystemMetrics } from './server/monitor';
import {
  buildSafeUploadFilename,
  createRateLimiter,
  generateId,
  isValidImageMime,
  isValidVideoMime,
  safeResolveInDir,
  verifySameOriginMutation,
} from './server/security';
import {
  attachSignalingServer,
  broadcastStudioState,
  disconnectCameraSocket,
} from './server/signaling';
import {
  getPublicStreamKeyInfo,
  getStudioState,
  readStreamKeyForServerOnly,
  regenerateCameraSlotToken,
  saveStreamKeySecurely,
  updateStudioState,
} from './server/storage';

ensureRuntimeDirectories();

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers suitable for AI Studio iframe + local studio
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use('/api', createRateLimiter(300, 60_000));
app.use('/api', verifySameOriginMutation);

// Serve uploaded local assets safely
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '1h' }));

// Configure Multer storages per asset type
function makeDiskStorage(dir: string, allowedExts: string[]) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dir),
    filename: (_req, file, cb) => {
      const safe = buildSafeUploadFilename(file.originalname, allowedExts);
      if (!safe) {
        cb(new Error('Unsupported file extension.'), '');
        return;
      }
      cb(null, safe);
    },
  });
}

const imageExts = ['.png', '.jpg', '.jpeg', '.webp'];
const logoUpload = multer({
  storage: makeDiskStorage(UPLOAD_DIRS.logos, imageExts),
  limits: { fileSize: Math.min(20, MAX_UPLOAD_MB) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (isValidImageMime(file.mimetype) && imageExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, JPEG, or WEBP images are allowed.'));
    }
  },
});

const adImageUpload = multer({
  storage: makeDiskStorage(UPLOAD_DIRS.ads, imageExts),
  limits: { fileSize: Math.min(25, MAX_UPLOAD_MB) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (isValidImageMime(file.mimetype) && imageExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, JPEG, or WEBP images are allowed.'));
    }
  },
});

const videoUpload = multer({
  storage: makeDiskStorage(UPLOAD_DIRS.videos, ['.mp4', '.m4v']),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (isValidVideoMime(file.mimetype) && ['.mp4', '.m4v'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only MP4 (H.264) video files are supported.'));
    }
  },
});

// Bounded idempotency cache so duplicate/rapid clicks never double-apply score or clock mutations
const processedRequestIds = new Set<string>();
const MAX_PROCESSED_REQUEST_IDS = 500;

function checkAndRememberRequestId(raw: unknown): { isDuplicate: boolean } {
  if (typeof raw !== 'string') return { isDuplicate: false };
  const id = raw.trim();
  if (!id || id.length > 128) return { isDuplicate: false };
  if (processedRequestIds.has(id)) return { isDuplicate: true };
  processedRequestIds.add(id);
  if (processedRequestIds.size > MAX_PROCESSED_REQUEST_IDS) {
    const oldest = processedRequestIds.values().next().value;
    if (oldest) processedRequestIds.delete(oldest);
  }
  return { isDuplicate: false };
}

// ======================== SYSTEM & HEALTH ========================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'Football Live Studio',
    uptimeSec: Math.round(process.uptime()),
    serverTimeMs: Date.now(),
  });
});

app.get('/api/system/info', (req, res) => {
  const httpsReady = hasLocalHttpsCerts() && process.env.ENABLE_LOCAL_HTTPS === 'true';
  const lanIps = getLanIpAddresses();
  const cpus = os.cpus();
  res.json({
    lanIps,
    port: PORT,
    protocol: httpsReady ? 'https' : req.protocol === 'https' ? 'https' : 'http',
    httpsConfigured: hasLocalHttpsCerts(),
    ffmpeg: ffmpegEngine.getCapabilities(),
    cpuCores: cpus.length,
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    ramTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
    nodeVersion: process.version,
    platform: process.platform,
    maxUploadMb: MAX_UPLOAD_MB,
  });
});

app.get('/api/system/metrics', (_req, res) => {
  res.json(collectSystemMetrics());
});

// ======================== STUDIO STATE ========================

app.get('/api/state', (_req, res) => {
  res.json(getStudioState());
});

app.patch('/api/state', (req, res) => {
  const body = req.body as Record<string, unknown>;
  const state = updateStudioState((s) => {
    if (
      typeof body.resolution === 'string' &&
      body.resolution in OUTPUT_RESOLUTIONS
    ) {
      s.resolution = body.resolution as OutputResolutionId;
      s.streamSettings.resolution = s.resolution;
    }
    if (typeof body.lowResourceMode === 'boolean') {
      s.lowResourceMode = body.lowResourceMode;
    }
    if (typeof body.previewPaused === 'boolean') {
      s.previewPaused = body.previewPaused;
    }
    if (
      body.transitionType === 'cut' ||
      body.transitionType === 'fade' ||
      body.transitionType === 'smooth'
    ) {
      s.transitionType = body.transitionType;
    }
    if (typeof body.transitionDurationMs === 'number') {
      s.transitionDurationMs = Math.max(0, Math.min(2000, body.transitionDurationMs));
    }
    if (body.previewCameraId === null || (typeof body.previewCameraId === 'string' && isValidCameraSlot(body.previewCameraId))) {
      s.previewCameraId = body.previewCameraId as CameraSlotId | null;
    }
    if (body.programCameraId === null || (typeof body.programCameraId === 'string' && isValidCameraSlot(body.programCameraId))) {
      s.programCameraId = body.programCameraId as CameraSlotId | null;
    }
    if (typeof body.previewSceneId === 'string') {
      s.previewSceneId = body.previewSceneId;
    }
    if (typeof body.programSceneId === 'string') {
      s.programSceneId = body.programSceneId;
    }
    if (
      body.adMode === 'hidden' ||
      body.adMode === 'l-shape' ||
      body.adMode === 'full-screen'
    ) {
      s.adMode = body.adMode;
    }
    if (typeof body.activeLayoutId === 'string') {
      s.activeLayoutId = body.activeLayoutId;
    }
    if (body.scoreboard && typeof body.scoreboard === 'object') {
      const incoming = body.scoreboard as Partial<typeof s.scoreboard>;
      const merged = {
        ...s.scoreboard,
        ...incoming,
        clock:
          incoming.clock && typeof incoming.clock === 'object'
            ? { ...s.scoreboard.clock, ...incoming.clock }
            : s.scoreboard.clock,
      };
      if (typeof merged.homeTeamName === 'string') {
        merged.homeTeamName = merged.homeTeamName.trim().slice(0, 32);
      }
      if (typeof merged.awayTeamName === 'string') {
        merged.awayTeamName = merged.awayTeamName.trim().slice(0, 32);
      }
      if (typeof merged.homeShortName === 'string') {
        merged.homeShortName = merged.homeShortName.trim().toUpperCase().slice(0, 6);
      }
      if (typeof merged.awayShortName === 'string') {
        merged.awayShortName = merged.awayShortName.trim().toUpperCase().slice(0, 6);
      }
      merged.homeScore = Math.max(0, Math.min(999, Math.floor(Number(merged.homeScore) || 0)));
      merged.awayScore = Math.max(0, Math.min(999, Math.floor(Number(merged.awayScore) || 0)));
      merged.opacity = Math.max(0.1, Math.min(1, Number(merged.opacity) || 0.96));
      merged.borderRadius = Math.max(0, Math.min(40, Number(merged.borderRadius) || 0));
      s.scoreboard = merged;
    }
    if (body.logo && typeof body.logo === 'object') {
      s.logo = { ...s.logo, ...(body.logo as Partial<typeof s.logo>) };
    }
    if (body.ticker && typeof body.ticker === 'object') {
      s.ticker = { ...s.ticker, ...(body.ticker as Partial<typeof s.ticker>) };
    }
    if (body.videoPlayback && typeof body.videoPlayback === 'object') {
      s.videoPlayback = {
        ...s.videoPlayback,
        ...(body.videoPlayback as Partial<typeof s.videoPlayback>),
      };
    }
    if (Array.isArray(body.layouts)) {
      s.layouts = (body.layouts as LShapeLayout[]).map((layout) => ({
        ...layout,
        leftAd: clampAdPlacement(layout.leftAd as AdPlacement),
        bottomAd: clampAdPlacement(layout.bottomAd as AdPlacement),
        fullScreenAd: clampAdPlacement(layout.fullScreenAd as AdPlacement),
      }));
    }
    if (Array.isArray(body.scenes)) {
      s.scenes = body.scenes as SceneConfig[];
    }
    if (Array.isArray(body.savedFilterPresets)) {
      s.savedFilterPresets = body.savedFilterPresets as CameraFilterPreset[];
    }
  });
  broadcastStudioState();
  res.json(state);
});

// ======================== LIVE SCOREBOARD & MATCH CLOCK ========================

app.post('/api/scoreboard/score', (req, res) => {
  const body = (req.body || {}) as {
    op?: string;
    side?: string;
    amount?: unknown;
    homeScore?: unknown;
    awayScore?: unknown;
    requestId?: unknown;
  };

  if (checkAndRememberRequestId(body.requestId).isDuplicate) {
    res.json({
      ok: true,
      duplicate: true,
      scoreboard: getStudioState().scoreboard,
      serverTimeMs: Date.now(),
    });
    return;
  }

  const op = body.op;
  let result: ReturnType<typeof applyScoreMutation>;
  const current = getStudioState().scoreboard;

  const parseStrictInteger = (val: unknown): number => {
    if (typeof val === 'number') return Number.isInteger(val) ? val : Number.NaN;
    if (typeof val === 'string' && /^\s*-?\d+\s*$/.test(val)) {
      return Number(val.trim());
    }
    return Number.NaN;
  };

  if (op === 'reset') {
    result = applyScoreMutation(current, { op: 'reset' });
  } else if (op === 'set') {
    result = applyScoreMutation(current, {
      op: 'set',
      homeScore: parseStrictInteger(body.homeScore),
      awayScore: parseStrictInteger(body.awayScore),
    });
  } else if (op === 'add' || op === 'subtract') {
    if (body.side !== 'home' && body.side !== 'away') {
      res.status(400).json({
        ok: false,
        error: 'Invalid team side. Use "home" or "away".',
        errorBn: 'সঠিক দল নির্বাচন করুন (Home বা Away)।',
      });
      return;
    }
    result = applyScoreMutation(current, {
      op,
      side: body.side,
      amount: parseStrictInteger(body.amount),
    });
  } else {
    res.status(400).json({
      ok: false,
      error: 'Unsupported score operation.',
      errorBn: 'অবৈধ স্কোর কমান্ড।',
    });
    return;
  }

  if (!result.ok) {
    res.status(400).json({
      ok: false,
      error: result.error,
      errorBn: 'সঠিক পূর্ণসংখ্যা (০ বা তার বেশি) দিন।',
    });
    return;
  }

  const state = updateStudioState((s) => {
    s.scoreboard.homeScore = result.homeScore;
    s.scoreboard.awayScore = result.awayScore;
  });

  // Zero FFmpeg restart: broadcasts directly to live canvas compositors via Socket.IO
  broadcastStudioState();
  res.json({
    ok: true,
    scoreboard: state.scoreboard,
    serverTimeMs: Date.now(),
  });
});

app.post('/api/scoreboard/timer', (req, res) => {
  const body = (req.body || {}) as {
    op?: string;
    seconds?: unknown;
    timeText?: unknown;
    initialSeconds?: unknown;
    setAsInitial?: unknown;
    requestId?: unknown;
  };

  if (checkAndRememberRequestId(body.requestId).isDuplicate) {
    res.json({
      ok: true,
      duplicate: true,
      scoreboard: getStudioState().scoreboard,
      serverTimeMs: Date.now(),
    });
    return;
  }

  const nowMs = Date.now();
  const op = body.op;
  let nextClock = getStudioState().scoreboard.clock;

  if (op === 'start' || op === 'pause' || op === 'resume') {
    nextClock = transitionMatchClock(nextClock, { op, nowMs });
  } else if (op === 'reset') {
    const parsedInitial =
      typeof body.initialSeconds === 'number' && Number.isFinite(body.initialSeconds)
        ? body.initialSeconds
        : undefined;
    nextClock = transitionMatchClock(nextClock, {
      op: 'reset',
      initialSeconds: parsedInitial,
    });
  } else if (op === 'set') {
    let targetSeconds: number | null = null;
    if (typeof body.timeText === 'string') {
      targetSeconds = parseMatchTimeInput(body.timeText);
    } else if (typeof body.seconds === 'number' && Number.isFinite(body.seconds) && body.seconds >= 0) {
      targetSeconds = Math.floor(body.seconds);
    }
    if (targetSeconds === null) {
      res.status(400).json({
        ok: false,
        error: 'Invalid match time format. Use MM:SS (e.g., 45:30 or 90:00).',
        errorBn: 'সময়ের ফরম্যাট সঠিক নয়। MM:SS আকারে দিন (যেমন: 40:47 বা 90:00)।',
      });
      return;
    }
    nextClock = transitionMatchClock(nextClock, {
      op: 'set',
      seconds: targetSeconds,
      nowMs,
      setAsInitial: Boolean(body.setAsInitial),
    });
  } else {
    res.status(400).json({
      ok: false,
      error: 'Unsupported timer operation.',
      errorBn: 'অবৈধ টাইমার কমান্ড।',
    });
    return;
  }

  const state = updateStudioState((s) => {
    s.scoreboard.clock = nextClock;
  });

  // Zero FFmpeg restart: broadcasts authoritative clock transition immediately
  broadcastStudioState();
  res.json({
    ok: true,
    scoreboard: state.scoreboard,
    serverTimeMs: nowMs,
  });
});

// ======================== DEDICATED /cam1 - /cam6 CAMERA SLOTS ========================

async function buildSlotInviteResponse(
  req: Request,
  slotId: CameraSlotId,
) {
  const cam = getStudioState().cameras.find((c) => c.id === slotId);
  if (!cam) return null;

  const lanIps = getLanIpAddresses();
  const useHttps = hasLocalHttpsCerts() && process.env.ENABLE_LOCAL_HTTPS === 'true';
  const proto = useHttps
    ? 'https'
    : req.headers['x-forwarded-proto'] === 'https'
      ? 'https'
      : 'http';
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const route = `/${slotId}`;
  const query = `?token=${encodeURIComponent(cam.token)}`;
  const primaryLanUrl = `${proto}://${lanIps[0]}:${PORT}${route}${query}`;
  const activeOriginUrl = hostHeader
    ? `${proto}://${String(hostHeader).split(',')[0].trim()}${route}${query}`
    : primaryLanUrl;

  const allUrls = Array.from(
    new Set([
      activeOriginUrl,
      ...lanIps.map((ip) => `${proto}://${ip}:${PORT}${route}${query}`),
    ]),
  );

  const qrCodeDataUrl = await QRCode.toDataURL(activeOriginUrl, {
    errorCorrectionLevel: 'M',
    width: 320,
    margin: 2,
    color: { dark: '#0B0E11', light: '#FFFFFF' },
  });

  return {
    cameraId: cam.id,
    route,
    cameraName: cam.name,
    token: cam.token,
    url: activeOriginUrl,
    qrCodeDataUrl,
    allUrls,
    httpsConfigured: hasLocalHttpsCerts(),
  };
}

app.get('/api/cameras/:slot/invite', createRateLimiter(60, 60_000), async (req, res) => {
  const slot = req.params.slot.toLowerCase();
  if (!isValidCameraSlot(slot)) {
    res.status(400).json({ error: 'Invalid camera slot. Use cam1 through cam6.' });
    return;
  }
  try {
    const data = await buildSlotInviteResponse(req, slot);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.post('/api/cameras/:slot/regenerate-token', createRateLimiter(30, 60_000), async (req, res) => {
  const slot = req.params.slot.toLowerCase();
  if (!isValidCameraSlot(slot)) {
    res.status(400).json({ error: 'Invalid camera slot. Use cam1 through cam6.' });
    return;
  }
  disconnectCameraSocket(slot, 'Session token rotated by operator');
  regenerateCameraSlotToken(slot);
  broadcastStudioState();
  try {
    const data = await buildSlotInviteResponse(req, slot);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.get('/api/cameras/qr', async (req, res) => {
  const url = String(req.query.url || '');
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    res.status(400).json({ error: 'Invalid camera URL.' });
    return;
  }
  try {
    const qrCodeDataUrl = await QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M',
      width: 320,
      margin: 2,
      color: { dark: '#0B0E11', light: '#FFFFFF' },
    });
    res.json({ qrCodeDataUrl });
  } catch {
    res.status(500).json({ error: 'Failed to generate QR code.' });
  }
});

app.patch('/api/cameras/:id', (req, res) => {
  const camId = req.params.id.toLowerCase();
  if (!isValidCameraSlot(camId)) {
    res.status(404).json({ error: 'Camera slot not found.' });
    return;
  }
  const body = req.body as Partial<CameraDevice> & { filter?: Partial<CameraFilterSettings> };
  let updated: CameraDevice | null = null;

  updateStudioState((state) => {
    const target = state.cameras.find((c) => c.id === camId);
    if (!target) return;
    if (typeof body.name === 'string' && body.name.trim()) {
      target.name = body.name.trim().slice(0, 48);
    }
    if (body.quality) {
      target.quality = { ...target.quality, ...body.quality };
    }
    if (body.filter) {
      target.filter = { ...target.filter, ...body.filter };
    }
    if (typeof body.audioEnabled === 'boolean') {
      target.audioEnabled = body.audioEnabled;
    }
    if (typeof body.volume === 'number') {
      target.volume = Math.max(0, Math.min(100, body.volume));
    }
    updated = target;
  });

  if (!updated) {
    res.status(404).json({ error: 'Camera not found.' });
    return;
  }
  broadcastStudioState();
  res.json(updated);
});

// ======================== FILE UPLOADS ========================

app.post('/api/uploads/logo', logoUpload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({
      error: 'Please select a valid PNG/JPG/WEBP logo file.',
      errorBn: 'একটি সঠিক PNG/JPG/WEBP লোগো ফাইল নির্বাচন করুন।',
    });
    return;
  }
  const url = `/uploads/logos/${req.file.filename}`;
  const label =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 60)
      : path.basename(req.file.originalname, path.extname(req.file.originalname));
  updateStudioState((state) => {
    state.logo.url = url;
    state.logo.name = label;
    state.logo.enabled = true;
  });
  broadcastStudioState();
  res.status(201).json({ url, name: label, filename: req.file.filename });
});

app.post('/api/uploads/ad', adImageUpload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({
      error: 'Please select a valid PNG/JPG/JPEG/WEBP advertisement image.',
      errorBn: 'একটি সঠিক PNG/JPG/JPEG/WEBP বিজ্ঞাপনের ছবি নির্বাচন করুন।',
    });
    return;
  }
  const url = `/uploads/ads/${req.file.filename}`;
  const name =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 60)
      : path.basename(req.file.originalname, path.extname(req.file.originalname));
  res.status(201).json({
    url,
    name,
    filename: req.file.filename,
    sizeBytes: req.file.size,
  });
});

app.post('/api/uploads/video', videoUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({
      error: 'Please select a valid MP4 (H.264) video file.',
      errorBn: 'একটি সঠিক MP4 (H.264) ভিডিও ফাইল নির্বাচন করুন।',
    });
    return;
  }
  const videoId = generateId('vid');
  const name =
    typeof req.body?.name === 'string' && req.body.name.trim()
      ? req.body.name.trim().slice(0, 60)
      : path.basename(req.file.originalname, path.extname(req.file.originalname));
  const thumbFilename = `${videoId}.jpg`;
  const meta = await ffmpegEngine.extractVideoMetadataAndThumbnail(req.file.path, thumbFilename);

  const item: VideoAdItem = {
    id: videoId,
    name,
    filename: req.file.filename,
    url: `/uploads/videos/${req.file.filename}`,
    thumbnailUrl: meta.thumbnailUrl,
    durationSec: meta.durationSec,
    sizeBytes: req.file.size,
    mimeType: req.file.mimetype,
    createdAt: new Date().toISOString(),
  };

  updateStudioState((state) => {
    state.videoAds.unshift(item);
  });
  broadcastStudioState();
  res.status(201).json(item);
});

app.delete('/api/uploads/video/:id', (req, res) => {
  const id = req.params.id;
  let removed: VideoAdItem | null = null;
  updateStudioState((state) => {
    const idx = state.videoAds.findIndex((v) => v.id === id);
    if (idx !== -1) {
      removed = state.videoAds.splice(idx, 1)[0];
      if (state.videoPlayback.activeVideoId === id) {
        state.videoPlayback = {
          activeVideoId: null,
          status: 'stopped',
          previousSceneId: null,
          currentTimeSec: 0,
          durationSec: 0,
        };
      }
    }
  });
  if (!removed) {
    res.status(404).json({ error: 'Video ad not found.' });
    return;
  }
  const safePath = safeResolveInDir(UPLOAD_DIRS.videos, (removed as VideoAdItem).filename);
  if (safePath && fs.existsSync(safePath)) {
    fs.unlinkSync(safePath);
  }
  const safeThumb = safeResolveInDir(UPLOAD_DIRS.thumbnails, `${id}.jpg`);
  if (safeThumb && fs.existsSync(safeThumb)) {
    fs.unlinkSync(safeThumb);
  }
  broadcastStudioState();
  res.json({ ok: true });
});

// ======================== FACEBOOK LIVE STREAMING ========================

app.get('/api/stream/settings', (_req, res) => {
  const state = getStudioState();
  const keyInfo = getPublicStreamKeyInfo();
  res.json({
    ...state.streamSettings,
    hasStreamKey: keyInfo.hasStreamKey,
    streamKeyPreview: keyInfo.streamKeyPreview,
  });
});

app.post('/api/stream/settings', (req, res) => {
  const body = req.body as Partial<StreamSettingsPublic> & {
    streamKey?: string;
    clearStreamKey?: boolean;
  };

  if (body.rtmpsUrl !== undefined) {
    const check = validateRtmpsUrl(String(body.rtmpsUrl));
    if (!check.valid) {
      res.status(400).json({
        error: check.reason,
        errorBn: 'Facebook RTMPS URL সঠিক নয়।',
      });
      return;
    }
  }

  let keyInfo = getPublicStreamKeyInfo();
  if (body.clearStreamKey) {
    saveStreamKeySecurely('');
    keyInfo = { hasStreamKey: false, streamKeyPreview: '' };
  } else if (typeof body.streamKey === 'string' && body.streamKey.trim().length > 0) {
    const preview = saveStreamKeySecurely(body.streamKey.trim());
    keyInfo = {
      hasStreamKey: preview.length > 0,
      streamKeyPreview: preview || maskStreamKey(body.streamKey),
    };
  }

  updateStudioState((state) => {
    if (typeof body.rtmpsUrl === 'string') {
      state.streamSettings.rtmpsUrl = body.rtmpsUrl.trim();
    }
    if (body.resolution && body.resolution in OUTPUT_RESOLUTIONS) {
      state.streamSettings.resolution = body.resolution;
      state.resolution = body.resolution;
    }
    if (body.fps === 24 || body.fps === 30 || body.fps === 60) {
      state.streamSettings.fps = body.fps;
    }
    if (typeof body.videoBitrateKbps === 'number') {
      state.streamSettings.videoBitrateKbps = Math.max(800, Math.min(12000, body.videoBitrateKbps));
    }
    if (typeof body.audioBitrateKbps === 'number') {
      state.streamSettings.audioBitrateKbps = Math.max(64, Math.min(320, body.audioBitrateKbps));
    }
    if (
      body.encoderPreference === 'auto' ||
      body.encoderPreference === 'hardware' ||
      body.encoderPreference === 'cpu'
    ) {
      state.streamSettings.encoderPreference = body.encoderPreference;
    }
    if (body.audio && typeof body.audio === 'object') {
      state.streamSettings.audio = {
        ...state.streamSettings.audio,
        ...body.audio,
      };
    }
    state.streamSettings.hasStreamKey = keyInfo.hasStreamKey;
    state.streamSettings.streamKeyPreview = keyInfo.streamKeyPreview;
  });

  broadcastStudioState();
  res.json(getStudioState().streamSettings);
});

app.get('/api/stream/status', (_req, res) => {
  res.json(ffmpegEngine.getStatus());
});

app.post('/api/stream/start', (_req, res) => {
  const state = getStudioState();
  const key = readStreamKeyForServerOnly();
  if (!key) {
    res.status(400).json({
      ok: false,
      error: 'Please save your Facebook Stream Key in Streaming Settings before starting live.',
      errorBn: 'লাইভ শুরু করার আগে Streaming Settings-এ Facebook Stream Key সেভ করুন।',
    });
    return;
  }
  const result = ffmpegEngine.startStream(state.streamSettings, key);
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json({ ok: true, status: ffmpegEngine.getStatus() });
});

app.post('/api/stream/stop', (_req, res) => {
  ffmpegEngine.stopStream();
  res.json({ ok: true, status: ffmpegEngine.getStatus() });
});

// Express upload/JSON error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({
      error:
        err.code === 'LIMIT_FILE_SIZE'
          ? `File exceeds maximum upload limit (${MAX_UPLOAD_MB} MB).`
          : err.message,
      errorBn: 'ফাইল আপলোড সীমা অতিক্রম করেছে বা ফাইলটি সঠিক নয়।',
    });
    return;
  }
  res.status(400).json({
    error: err.message || 'Request failed.',
    errorBn: 'অনুরোধ সম্পন্ন করা যায়নি।',
  });
});

// ======================== SERVER BOOTSTRAP ========================

async function startServer() {
  await ffmpegEngine.probeCapabilities();

  const useLocalHttps =
    hasLocalHttpsCerts() && process.env.ENABLE_LOCAL_HTTPS === 'true';

  const httpServer = useLocalHttps
    ? https.createServer(
        {
          key: fs.readFileSync(CERT_KEY_PATH),
          cert: fs.readFileSync(CERT_PATH),
        },
        app,
      )
    : http.createServer(app);

  attachSignalingServer(httpServer);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Ensure graceful FFmpeg cleanup on exit
  const shutdown = () => {
    ffmpegEngine.stopStream();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  httpServer.listen(PORT, '0.0.0.0', () => {
    const ips = getLanIpAddresses();
    const proto = useLocalHttps ? 'https' : 'http';
    const ffmpegCap = ffmpegEngine.getCapabilities();
    console.log(`Football Live Studio running on ${proto}://localhost:${PORT}`);
    console.log(`LAN Access: ${ips.map((ip) => `${proto}://${ip}:${PORT}`).join(', ')}`);
    console.log(
      `FFmpeg: ${ffmpegCap.available ? ffmpegCap.version : 'Not found in PATH'}`,
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
