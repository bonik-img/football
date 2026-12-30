import crypto from 'crypto';
import fs from 'fs';
import type { CameraDevice, CameraSlotId, StudioState } from '../shared/types';
import {
  CAMERA_SLOT_IDS,
  DEFAULT_STADIUM_FALLBACK_URL,
  OUTPUT_RESOLUTIONS,
  createDefaultCameraSlots,
  createInitialStudioState,
} from '../shared/presets';
import { maskStreamKey } from '../shared/studioLogic';
import { KEY_FILE, SECRET_FILE, STATE_FILE, ensureRuntimeDirectories } from './config';
import { generateSessionToken } from './security';

interface EncryptedSecretPayload {
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

let inMemoryState: StudioState | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function getOrCreateMasterKey(): Buffer {
  const envSecret = process.env.STUDIO_MASTER_KEY;
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  ensureRuntimeDirectories();
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

export function saveStreamKeySecurely(rawKey: string): string {
  ensureRuntimeDirectories();
  const trimmed = rawKey.trim();
  if (!trimmed) {
    if (fs.existsSync(SECRET_FILE)) {
      fs.unlinkSync(SECRET_FILE);
    }
    return '';
  }
  const key = getOrCreateMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload: EncryptedSecretPayload = {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(SECRET_FILE, JSON.stringify(payload, null, 2), { mode: 0o600 });
  return maskStreamKey(trimmed);
}

export function readStreamKeyForServerOnly(): string | null {
  try {
    if (!fs.existsSync(SECRET_FILE)) return null;
    const raw = fs.readFileSync(SECRET_FILE, 'utf8');
    const payload = JSON.parse(raw) as EncryptedSecretPayload;
    const key = getOrCreateMasterKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(payload.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function getPublicStreamKeyInfo(): { hasStreamKey: boolean; streamKeyPreview: string } {
  const key = readStreamKeyForServerOnly();
  if (!key) return { hasStreamKey: false, streamKeyPreview: '' };
  return { hasStreamKey: true, streamKeyPreview: maskStreamKey(key) };
}

function normalizeCameraSlots(existing: unknown): CameraDevice[] {
  const defaults = createDefaultCameraSlots(generateSessionToken);
  if (!Array.isArray(existing)) return defaults;

  const existingById = new Map<string, Partial<CameraDevice>>();
  for (const item of existing) {
    if (item && typeof item === 'object' && typeof (item as CameraDevice).id === 'string') {
      existingById.set((item as CameraDevice).id, item as Partial<CameraDevice>);
    }
  }

  return CAMERA_SLOT_IDS.map((slotId, index) => {
    const def = defaults[index];
    const saved = existingById.get(slotId);
    const token =
      saved?.token && typeof saved.token === 'string' && saved.token.length >= 16
        ? saved.token
        : generateSessionToken();

    return {
      ...def,
      ...(saved || {}),
      id: slotId,
      route: `/${slotId}`,
      token,
      // On server cold boot, live phone connections start offline until reconnected
      status: 'waiting',
      filter: { ...def.filter, ...(saved?.filter || {}) },
      quality: { ...def.quality, ...(saved?.quality || {}) },
      stats: { ...def.stats, health: 'offline', actualFps: 0, bitrateKbps: 0 },
    };
  });
}

function migrateResolution(raw: unknown): '1920x1080' | '1280x720' {
  if (raw === '1920x1080' || raw === '1280x720') return raw;
  if (raw === '720x1280') return '1280x720';
  return '1920x1080';
}

function hydrateState(parsed: Partial<StudioState>): StudioState {
  const base = createInitialStudioState();
  const keyInfo = getPublicStreamKeyInfo();
  const resolution = migrateResolution(parsed.resolution);
  const wasLegacyPortrait =
    typeof parsed.resolution === 'string' && !(parsed.resolution in OUTPUT_RESOLUTIONS);

  const fallbackImageUrl =
    !parsed.fallbackImageUrl || parsed.fallbackImageUrl.includes('stadium_pitch_fallback')
      ? DEFAULT_STADIUM_FALLBACK_URL
      : parsed.fallbackImageUrl;

  const cameras = normalizeCameraSlots(parsed.cameras);

  return {
    ...base,
    ...parsed,
    resolution,
    lowResourceMode: Boolean(parsed.lowResourceMode),
    previewPaused: Boolean(parsed.previewPaused),
    previewCameraId:
      parsed.previewCameraId && CAMERA_SLOT_IDS.includes(parsed.previewCameraId)
        ? parsed.previewCameraId
        : 'cam1',
    programCameraId:
      parsed.programCameraId && CAMERA_SLOT_IDS.includes(parsed.programCameraId)
        ? parsed.programCameraId
        : 'cam1',
    fallbackImageUrl,
    cameras,
    scoreboard: (() => {
      if (wasLegacyPortrait || !parsed.scoreboard || typeof parsed.scoreboard !== 'object') {
        return base.scoreboard;
      }
      const saved = parsed.scoreboard;
      const isLegacyVerticalBox =
        typeof saved.width === 'number' &&
        typeof saved.height === 'number' &&
        saved.width < 320 &&
        saved.height > 85;
      const savedClock =
        saved.clock && typeof saved.clock === 'object' ? saved.clock : undefined;
      return {
        ...base.scoreboard,
        ...saved,
        width: isLegacyVerticalBox ? base.scoreboard.width : saved.width ?? base.scoreboard.width,
        height: isLegacyVerticalBox ? base.scoreboard.height : saved.height ?? base.scoreboard.height,
        fontSize: isLegacyVerticalBox ? base.scoreboard.fontSize : saved.fontSize ?? base.scoreboard.fontSize,
        scoreSize: isLegacyVerticalBox ? base.scoreboard.scoreSize : saved.scoreSize ?? base.scoreboard.scoreSize,
        homeScore:
          typeof saved.homeScore === 'number' && Number.isFinite(saved.homeScore)
            ? Math.max(0, Math.floor(saved.homeScore))
            : base.scoreboard.homeScore,
        awayScore:
          typeof saved.awayScore === 'number' && Number.isFinite(saved.awayScore)
            ? Math.max(0, Math.floor(saved.awayScore))
            : base.scoreboard.awayScore,
        homeTeamName:
          typeof saved.homeTeamName === 'string' && saved.homeTeamName.trim()
            ? saved.homeTeamName.trim().slice(0, 32)
            : base.scoreboard.homeTeamName,
        awayTeamName:
          typeof saved.awayTeamName === 'string' && saved.awayTeamName.trim()
            ? saved.awayTeamName.trim().slice(0, 32)
            : base.scoreboard.awayTeamName,
        homeShortName:
          typeof saved.homeShortName === 'string' && saved.homeShortName.trim()
            ? saved.homeShortName.trim().toUpperCase().slice(0, 6)
            : base.scoreboard.homeShortName,
        awayShortName:
          typeof saved.awayShortName === 'string' && saved.awayShortName.trim()
            ? saved.awayShortName.trim().toUpperCase().slice(0, 6)
            : base.scoreboard.awayShortName,
        clock: {
          ...base.scoreboard.clock,
          ...(savedClock || {}),
          status: savedClock?.status === 'running' ? 'running' : 'paused',
          baseSeconds:
            typeof savedClock?.baseSeconds === 'number' && Number.isFinite(savedClock.baseSeconds)
              ? Math.max(0, savedClock.baseSeconds)
              : base.scoreboard.clock.baseSeconds,
          startedAtMs:
            savedClock?.status === 'running' && typeof savedClock?.startedAtMs === 'number'
              ? savedClock.startedAtMs
              : null,
          initialSeconds:
            typeof savedClock?.initialSeconds === 'number' &&
            Number.isFinite(savedClock.initialSeconds)
              ? Math.max(0, Math.floor(savedClock.initialSeconds))
              : base.scoreboard.clock.initialSeconds,
        },
      };
    })(),
    logo: wasLegacyPortrait ? base.logo : { ...base.logo, ...(parsed.logo || {}) },
    ticker: {
      ...base.ticker,
      ...(parsed.ticker || {}),
      messages: Array.isArray(parsed.ticker?.messages)
        ? parsed.ticker.messages.map((m) =>
            m.replace(/Portrait 9:16/gi, '16:9 HD'),
          )
        : base.ticker.messages,
    },
    layouts:
      !wasLegacyPortrait && Array.isArray(parsed.layouts) && parsed.layouts.length > 0
        ? parsed.layouts
        : base.layouts,
    scenes:
      !wasLegacyPortrait && Array.isArray(parsed.scenes) && parsed.scenes.length > 0
        ? parsed.scenes
        : base.scenes,
    videoAds: Array.isArray(parsed.videoAds) ? parsed.videoAds : base.videoAds,
    videoPlayback: {
      activeVideoId: null,
      status: 'stopped',
      previousSceneId: null,
      currentTimeSec: 0,
      durationSec: 0,
    },
    savedFilterPresets:
      Array.isArray(parsed.savedFilterPresets) && parsed.savedFilterPresets.length > 0
        ? parsed.savedFilterPresets
        : base.savedFilterPresets,
    streamSettings: {
      ...base.streamSettings,
      ...(parsed.streamSettings || {}),
      resolution: migrateResolution(parsed.streamSettings?.resolution || resolution),
      audio: {
        ...base.streamSettings.audio,
        ...(parsed.streamSettings?.audio || {}),
      },
      hasStreamKey: keyInfo.hasStreamKey,
      streamKeyPreview: keyInfo.streamKeyPreview,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function getStudioState(): StudioState {
  if (inMemoryState) return inMemoryState;
  ensureRuntimeDirectories();
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<StudioState>;
      inMemoryState = hydrateState(parsed);
      persistStateNow();
      return inMemoryState;
    }
  } catch (err) {
    console.warn('Could not load saved studio state; initializing defaults:', (err as Error).message);
  }
  inMemoryState = createInitialStudioState();
  inMemoryState.cameras = createDefaultCameraSlots(generateSessionToken);
  const keyInfo = getPublicStreamKeyInfo();
  inMemoryState.streamSettings.hasStreamKey = keyInfo.hasStreamKey;
  inMemoryState.streamSettings.streamKeyPreview = keyInfo.streamKeyPreview;
  persistStateNow();
  return inMemoryState;
}

export function schedulePersistState(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    persistStateNow();
  }, 250);
}

export function persistStateNow(): void {
  if (!inMemoryState) return;
  try {
    ensureRuntimeDirectories();
    const tmpPath = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(inMemoryState, null, 2), 'utf8');
    fs.renameSync(tmpPath, STATE_FILE);
  } catch (err) {
    console.error('Failed to persist studio state:', (err as Error).message);
  }
}

export function updateStudioState(updater: (state: StudioState) => void): StudioState {
  const state = getStudioState();
  updater(state);
  state.updatedAt = new Date().toISOString();
  schedulePersistState();
  return state;
}

export function findCameraBySlotAndToken(
  slotId: CameraSlotId,
  token: string,
): CameraDevice | null {
  if (!token || token.length < 16) return null;
  const state = getStudioState();
  const cam = state.cameras.find((c) => c.id === slotId);
  if (!cam) return null;
  // Constant-time comparison prevents token timing leaks and blocks cross-slot reuse
  const a = Buffer.from(cam.token, 'utf8');
  const b = Buffer.from(token, 'utf8');
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? cam : null;
}

export function regenerateCameraSlotToken(slotId: CameraSlotId): CameraDevice | null {
  let updated: CameraDevice | null = null;
  updateStudioState((state) => {
    const cam = state.cameras.find((c) => c.id === slotId);
    if (!cam) return;
    cam.token = generateSessionToken();
    cam.status = 'waiting';
    cam.stats = { ...cam.stats, health: 'offline', actualFps: 0, bitrateKbps: 0 };
    updated = cam;
  });
  return updated;
}
