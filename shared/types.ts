export type OutputResolutionId = '1920x1080' | '1280x720';

export type CameraSlotId = 'cam1' | 'cam2' | 'cam3' | 'cam4' | 'cam5' | 'cam6';

export interface OutputResolution {
  id: OutputResolutionId;
  label: string;
  width: number;
  height: number;
  aspectRatio: '16:9';
}

export type CameraQualityPreset = '480p' | '720p' | '1080p';
export type CameraFpsOption = 15 | 24 | 30 | 60;
export type QualityMode = 'auto' | 'manual';
export type TransitionType = 'cut' | 'fade' | 'smooth';
export type StreamStatus =
  | 'offline'
  | 'connecting'
  | 'live'
  | 'disconnected'
  | 'error';

export type NavSection =
  | 'dashboard'
  | 'cameras'
  | 'scoreboard'
  | 'advertisements'
  | 'video-ads'
  | 'ticker'
  | 'scenes'
  | 'settings';

export type FilterPresetName =
  | 'Natural'
  | 'Bright'
  | 'Warm'
  | 'Cool'
  | 'Vivid'
  | 'Black & White';

export interface CameraFilterSettings {
  brightness: number; // 0 to 200 (100 default)
  contrast: number; // 0 to 200 (100 default)
  saturation: number; // 0 to 200 (100 default)
  temperature: number; // -50 (cool) to +50 (warm)
  hue: number; // -180 to 180 (0 default)
  blur: number; // 0 to 10 px
  grayscale: number; // 0 to 100 %
  sharpness: number; // 0 to 100 (applied via FFmpeg unsharp + canvas contrast)
  presetName: FilterPresetName | 'Custom';
}

export interface CameraFilterPreset {
  id: string;
  name: string;
  settings: CameraFilterSettings;
}

export interface CameraQualitySettings {
  mode: QualityMode;
  resolution: CameraQualityPreset;
  fps: CameraFpsOption;
  bitrateKbps: number; // 500 to 6000
}

export interface CameraNetworkStats {
  bitrateKbps: number;
  packetLossPct: number;
  rttMs: number;
  actualWidth: number;
  actualHeight: number;
  actualFps: number;
  health: 'good' | 'fair' | 'poor' | 'offline';
  supportedResolutions?: CameraQualityPreset[];
  supportedFps?: CameraFpsOption[];
}

export interface CameraDevice {
  id: CameraSlotId;
  route: string; // e.g., "/cam1"
  name: string;
  token: string;
  status: 'waiting' | 'connected' | 'disconnected';
  facingMode: 'environment' | 'user';
  quality: CameraQualitySettings;
  filter: CameraFilterSettings;
  stats: CameraNetworkStats;
  audioEnabled: boolean;
  volume: number; // 0 to 100
  createdAt: string;
  lastSeenAt?: string;
}

export interface MatchClockState {
  status: 'paused' | 'running';
  baseSeconds: number; // accumulated seconds at last state transition
  startedAtMs: number | null; // epoch ms when running started
  initialSeconds: number; // configured start/reset point (e.g., 0 or 2700 for 45:00)
}

export interface ScoreboardConfig {
  enabled: boolean;
  homeTeamName: string;
  awayTeamName: string;
  homeShortName: string; // e.g., "ESP"
  awayShortName: string; // e.g., "BRA"
  homeColor: string; // hex indicator color
  awayColor: string; // hex indicator color
  homeScore: number;
  awayScore: number;
  scoreLabel: string; // legacy optional label kept for compatibility
  textColor: string;
  bgColor: string; // team bar background
  scoreBgColor: string; // center score cell background
  timerBgColor: string; // left match clock background
  accentColor: string;
  fontSize: number; // team short name font size relative to 1920x1080 baseline
  scoreSize: number; // score digit font size relative to 1920x1080 baseline
  x: number; // % from left (0-100)
  y: number; // % from top (0-100)
  width: number; // px relative to 1920x1080
  height: number; // px relative to 1920x1080
  borderRadius: number; // px
  opacity: number; // 0 to 1
  clock: MatchClockState;
}

export type LogoAnimation = 'none' | 'fade' | 'pulse' | 'float';

export interface LogoConfig {
  enabled: boolean;
  url: string;
  name: string;
  x: number; // % from left (0-100)
  y: number; // % from top (0-100)
  width: number; // px relative to 1920x1080
  height: number; // px relative to 1920x1080
  opacity: number; // 0 to 1
  bgColor: string; // transparent or hex
  borderRadius: number;
  animation: LogoAnimation;
}

export type AdDisplayMode = 'hidden' | 'l-shape' | 'full-screen';

export interface AdPlacement {
  id: string;
  slot: 'left-vertical' | 'bottom-horizontal' | 'full-screen';
  name: string;
  imageUrl: string;
  x: number; // % of 16:9 canvas width
  y: number; // % of 16:9 canvas height
  width: number; // % of 16:9 canvas width
  height: number; // % of 16:9 canvas height
  opacity: number; // 0 to 1
  borderWidth: number; // px at 1920x1080 baseline
  borderColor: string;
  borderRadius: number; // px at 1920x1080 baseline
  visible: boolean;
}

export interface LShapeLayout {
  id: string;
  name: string;
  isDefault?: boolean;
  leftAd: AdPlacement;
  bottomAd: AdPlacement;
  fullScreenAd: AdPlacement;
}

export interface VideoAdItem {
  id: string;
  name: string;
  filename: string;
  url: string;
  thumbnailUrl?: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
}

export interface VideoAdPlaybackState {
  activeVideoId: string | null;
  status: 'stopped' | 'playing' | 'paused';
  previousSceneId: string | null;
  currentTimeSec: number;
  durationSec: number;
}

export interface TickerConfig {
  enabled: boolean;
  messages: string[];
  textColor: string;
  bgColor: string;
  fontSize: number; // px at 1920x1080 baseline
  fontFamily: string;
  speed: number; // px per second at 1920x1080 baseline
  position: 'bottom' | 'above-ad' | 'top';
  paddingY: number; // px at 1920x1080 baseline
  paddingX: number; // px at 1920x1080 baseline
  direction: 'left' | 'right';
}

export interface SceneConfig {
  id: string;
  name: string;
  type: 'main-camera' | 'l-shape-ad' | 'full-screen-ad' | 'video-ad' | 'custom';
  isDefault?: boolean;
  cameraId: CameraSlotId | null;
  showScoreboard: boolean;
  showLogo: boolean;
  adMode: AdDisplayMode;
  layoutId: string;
  showTicker: boolean;
  bgColor: string;
}

export interface AudioSettings {
  micEnabled: boolean;
  micDeviceId: string;
  micVolume: number; // 0 to 100
  masterVolume: number; // 0 to 100
  masterMuted: boolean;
  sourceMode: 'mixed' | 'mic-only' | 'camera-only' | 'video-only';
  monitorEnabled: boolean;
}

export interface StreamSettingsPublic {
  rtmpsUrl: string;
  hasStreamKey: boolean;
  streamKeyPreview: string; // e.g., "••••••••a1b2"
  resolution: OutputResolutionId;
  fps: 24 | 30 | 60;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoderPreference: 'auto' | 'hardware' | 'cpu';
  audio: AudioSettings;
}

export interface StreamRuntimeStatus {
  status: StreamStatus;
  errorMessage: string | null;
  errorMessageBn: string | null;
  encoderUsed: string | null;
  fps: number;
  bitrateKbps: number;
  droppedFrames: number;
  framesEncoded: number;
  durationSec: number;
  startedAt: string | null;
  ffmpegAvailable: boolean;
}

export interface SystemMetrics {
  cpuUsagePct: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramUsagePct: number;
  gpuUsagePct: number | null; // null when unavailable (never faked)
  gpuName: string | null;
  activeCameras: number;
  connectedPhones: number;
  streamStatus: StreamStatus;
  streamingFps: number;
  outputResolution: OutputResolutionId;
  encodingStatus: string;
  networkStatus: 'online' | 'degraded' | 'offline';
  bitrateKbps: number;
  droppedFrames: number;
  streamDurationSec: number;
  timestamp: string;
  warnings: string[];
}

export interface SystemInfo {
  lanIps: string[];
  port: number;
  protocol: 'http' | 'https';
  httpsConfigured: boolean;
  ffmpeg: {
    available: boolean;
    version: string | null;
    hardwareEncoders: string[]; // ONLY runtime-verified working encoders
    listedHardwareEncoders?: string[]; // Listed in ffmpeg -encoders (may fail on missing driver/hardware)
    cpuEncoder: string | null;
  };
  cpuCores?: number;
  cpuModel?: string;
  ramTotalMb?: number;
  nodeVersion: string;
  platform: string;
  maxUploadMb: number;
}

export interface StudioState {
  resolution: OutputResolutionId;
  lowResourceMode: boolean;
  previewPaused: boolean;
  transitionType: TransitionType;
  transitionDurationMs: number;
  previewCameraId: CameraSlotId | null;
  programCameraId: CameraSlotId | null;
  previewSceneId: string;
  programSceneId: string;
  adMode: AdDisplayMode;
  activeLayoutId: string;
  fallbackImageUrl: string;
  cameras: CameraDevice[];
  savedFilterPresets: CameraFilterPreset[];
  scoreboard: ScoreboardConfig;
  logo: LogoConfig;
  layouts: LShapeLayout[];
  videoAds: VideoAdItem[];
  videoPlayback: VideoAdPlaybackState;
  ticker: TickerConfig;
  scenes: SceneConfig[];
  streamSettings: StreamSettingsPublic;
  updatedAt: string;
}

export interface CameraInviteResponse {
  cameraId: CameraSlotId;
  route: string;
  cameraName: string;
  token: string;
  url: string;
  qrCodeDataUrl: string;
  allUrls: string[];
  httpsConfigured: boolean;
}
