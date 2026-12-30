import type {
  CameraDevice,
  CameraInviteResponse,
  CameraSlotId,
  ScoreboardConfig,
  StreamRuntimeStatus,
  StreamSettingsPublic,
  StudioState,
  SystemInfo,
  SystemMetrics,
  VideoAdItem,
} from '../../shared/types';

export interface ScoreMutationPayload {
  op: 'add' | 'subtract' | 'set' | 'reset';
  side?: 'home' | 'away';
  amount?: number;
  homeScore?: number;
  awayScore?: number;
  requestId?: string;
}

export interface TimerMutationPayload {
  op: 'start' | 'pause' | 'resume' | 'reset' | 'set';
  seconds?: number;
  timeText?: string;
  initialSeconds?: number;
  setAsInitial?: boolean;
  requestId?: string;
}

export interface ScoreboardMutationResponse {
  ok: boolean;
  duplicate?: boolean;
  scoreboard: ScoreboardConfig;
  serverTimeMs: number;
}

export function makeRequestId(prefix = 'req'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Studio-Request': '1',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.errorBn || data?.error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const studioApi = {
  getHealth: () =>
    apiRequest<{ ok: boolean; service: string; uptimeSec: number; serverTimeMs: number }>(
      '/api/health',
    ),
  getSystemInfo: () => apiRequest<SystemInfo>('/api/system/info'),
  getMetrics: () => apiRequest<SystemMetrics>('/api/system/metrics'),
  getState: () => apiRequest<StudioState>('/api/state'),
  patchState: (partial: Partial<StudioState>) =>
    apiRequest<StudioState>('/api/state', {
      method: 'PATCH',
      body: JSON.stringify(partial),
    }),
  mutateScore: (payload: ScoreMutationPayload) =>
    apiRequest<ScoreboardMutationResponse>('/api/scoreboard/score', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        requestId: payload.requestId || makeRequestId('score'),
      }),
    }),
  mutateMatchTimer: (payload: TimerMutationPayload) =>
    apiRequest<ScoreboardMutationResponse>('/api/scoreboard/timer', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        requestId: payload.requestId || makeRequestId('clock'),
      }),
    }),
  getCameraSlotInvite: (slot: CameraSlotId) =>
    apiRequest<CameraInviteResponse>(`/api/cameras/${encodeURIComponent(slot)}/invite`),
  regenerateCameraToken: (slot: CameraSlotId) =>
    apiRequest<CameraInviteResponse>(
      `/api/cameras/${encodeURIComponent(slot)}/regenerate-token`,
      { method: 'POST' },
    ),
  getQrCode: (url: string) =>
    apiRequest<{ qrCodeDataUrl: string }>(`/api/cameras/qr?url=${encodeURIComponent(url)}`),
  updateCamera: (id: CameraSlotId, patch: Partial<CameraDevice>) =>
    apiRequest<CameraDevice>(`/api/cameras/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  uploadLogo: (file: File, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return apiRequest<{ url: string; name: string; filename: string }>('/api/uploads/logo', {
      method: 'POST',
      body: fd,
    });
  },
  uploadAdImage: (file: File, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return apiRequest<{ url: string; name: string; filename: string; sizeBytes: number }>(
      '/api/uploads/ad',
      { method: 'POST', body: fd },
    );
  },
  uploadVideoAd: (file: File, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return apiRequest<VideoAdItem>('/api/uploads/video', {
      method: 'POST',
      body: fd,
    });
  },
  deleteVideoAd: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/uploads/video/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getStreamSettings: () => apiRequest<StreamSettingsPublic>('/api/stream/settings'),
  saveStreamSettings: (
    payload: Partial<StreamSettingsPublic> & { streamKey?: string; clearStreamKey?: boolean },
  ) =>
    apiRequest<StreamSettingsPublic>('/api/stream/settings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getStreamStatus: () => apiRequest<StreamRuntimeStatus>('/api/stream/status'),
  startStream: () =>
    apiRequest<{ ok: boolean; status: StreamRuntimeStatus; error?: string; errorBn?: string }>(
      '/api/stream/start',
      { method: 'POST' },
    ),
  stopStream: () =>
    apiRequest<{ ok: boolean; status: StreamRuntimeStatus }>('/api/stream/stop', {
      method: 'POST',
    }),
};
