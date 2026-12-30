import fs from 'fs';
import os from 'os';
import path from 'path';

export const ROOT_DIR = process.cwd();
export const PORT = Number(process.env.PORT || 3000);
export const MAX_UPLOAD_MB = Math.max(
  10,
  Math.min(500, Number(process.env.MAX_UPLOAD_MB || 150)),
);

export const STORAGE_DIR = path.join(ROOT_DIR, 'storage');
export const STATE_FILE = path.join(STORAGE_DIR, 'studio-state.json');
export const SECRET_FILE = path.join(STORAGE_DIR, 'stream-secret.json');
export const KEY_FILE = path.join(STORAGE_DIR, '.master.key');
export const CERTS_DIR = path.join(STORAGE_DIR, 'certs');
export const CERT_PATH = path.join(CERTS_DIR, 'localhost.crt');
export const CERT_KEY_PATH = path.join(CERTS_DIR, 'localhost.key');

export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const UPLOAD_DIRS = {
  logos: path.join(UPLOADS_DIR, 'logos'),
  ads: path.join(UPLOADS_DIR, 'ads'),
  videos: path.join(UPLOADS_DIR, 'videos'),
  thumbnails: path.join(UPLOADS_DIR, 'thumbnails'),
};

export function ensureRuntimeDirectories(): void {
  const dirs = [
    STORAGE_DIR,
    CERTS_DIR,
    UPLOADS_DIR,
    UPLOAD_DIRS.logos,
    UPLOAD_DIRS.ads,
    UPLOAD_DIRS.videos,
    UPLOAD_DIRS.thumbnails,
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function getLanIpAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name] || [];
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        ips.push(entry.address);
      }
    }
  }
  return ips.length > 0 ? ips : ['127.0.0.1'];
}

export function hasLocalHttpsCerts(): boolean {
  return fs.existsSync(CERT_PATH) && fs.existsSync(CERT_KEY_PATH);
}
