import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { EventEmitter } from 'events';
import path from 'path';
import type { StreamRuntimeStatus, StreamSettingsPublic } from '../shared/types';
import {
  buildFfmpegLiveStreamArgs,
  buildRtmpsTargetUrl,
  parseFfmpegProgressLine,
  redactSecret,
  validateRtmpsUrl,
} from '../shared/studioLogic';
import { UPLOAD_DIRS } from './config';

export interface FfmpegCapabilities {
  available: boolean;
  version: string | null;
  hardwareEncoders: string[]; // Runtime-verified working hardware encoders ONLY
  listedHardwareEncoders: string[]; // Reported by `ffmpeg -encoders`
  cpuEncoder: string | null;
}

const MAX_STDIN_BUFFER_BYTES = 2 * 1024 * 1024; // 2 MB cap prevents unbounded RAM queue on 4GB PCs

class FfmpegStreamingEngine extends EventEmitter {
  private process: ChildProcessWithoutNullStreams | null = null;
  private activeSecret: string | null = null;
  private startedAtMs: number | null = null;
  private durationTimer: ReturnType<typeof setInterval> | null = null;
  private stdinDraining = false;
  private capabilities: FfmpegCapabilities = {
    available: false,
    version: null,
    hardwareEncoders: [],
    listedHardwareEncoders: [],
    cpuEncoder: null,
  };
  private status: StreamRuntimeStatus = {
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

  getCapabilities(): FfmpegCapabilities {
    return this.capabilities;
  }

  getStatus(): StreamRuntimeStatus {
    return { ...this.status, ffmpegAvailable: this.capabilities.available };
  }

  async probeCapabilities(): Promise<FfmpegCapabilities> {
    const versionOut = await this.runCommandCapture('ffmpeg', ['-version']);
    if (!versionOut.ok) {
      this.capabilities = {
        available: false,
        version: null,
        hardwareEncoders: [],
        listedHardwareEncoders: [],
        cpuEncoder: null,
      };
      this.status.ffmpegAvailable = false;
      return this.capabilities;
    }

    const firstLine = versionOut.stdout.split('\n')[0] || 'FFmpeg detected';
    const encodersOut = await this.runCommandCapture('ffmpeg', ['-hide_banner', '-encoders']);
    // Prioritize Intel Quick Sync (h264_qsv) first for i3 7th Gen / Intel HD Graphics target
    const hwCandidates = ['h264_qsv', 'h264_nvenc', 'h264_amf', 'h264_vaapi'];
    const listedHardwareEncoders = encodersOut.ok
      ? hwCandidates.filter((enc) => encodersOut.stdout.includes(enc))
      : [];

    // NEVER claim a hardware encoder (like Intel QSV) works solely because it is listed;
    // run a tiny 1-frame encode probe with a short timeout to verify real driver/hardware support.
    const verifiedHardwareEncoders: string[] = [];
    for (const enc of listedHardwareEncoders) {
      const probeArgs = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=256x144:d=0.1',
        '-frames:v',
        '1',
        '-c:v',
        enc,
        '-f',
        'null',
        '-',
      ];
      const probe = await this.runCommandCapture('ffmpeg', probeArgs, 3500);
      if (probe.ok) {
        verifiedHardwareEncoders.push(enc);
      }
    }

    const cpuEncoder =
      encodersOut.ok && encodersOut.stdout.includes('libx264') ? 'libx264' : null;

    this.capabilities = {
      available: true,
      version: firstLine.trim(),
      hardwareEncoders: verifiedHardwareEncoders,
      listedHardwareEncoders,
      cpuEncoder,
    };
    this.status.ffmpegAvailable = true;
    return this.capabilities;
  }

  private runCommandCapture(
    cmd: string,
    args: string[],
    timeoutMs = 10_000,
  ): Promise<{ ok: boolean; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (res: { ok: boolean; stdout: string; stderr: string }) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };
      try {
        const proc = spawn(cmd, args, { shell: false });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
          done({ ok: false, stdout, stderr: stderr + '\nProbe timed out.' });
        }, timeoutMs);
        timer.unref();
        proc.stdout.on('data', (chunk: Buffer) => {
          if (stdout.length < 256_000) stdout += chunk.toString('utf8');
        });
        proc.stderr.on('data', (chunk: Buffer) => {
          if (stderr.length < 64_000) stderr += chunk.toString('utf8');
        });
        proc.on('error', () => {
          clearTimeout(timer);
          done({ ok: false, stdout, stderr });
        });
        proc.on('close', (code) => {
          clearTimeout(timer);
          done({ ok: code === 0, stdout, stderr });
        });
      } catch {
        done({ ok: false, stdout: '', stderr: '' });
      }
    });
  }

  async extractVideoMetadataAndThumbnail(
    videoPath: string,
    thumbnailFilename: string,
  ): Promise<{ durationSec: number; thumbnailUrl?: string }> {
    let durationSec = 0;
    const probe = await this.runCommandCapture('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      videoPath,
    ]);
    if (probe.ok) {
      const parsed = Number(probe.stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        durationSec = Math.round(parsed * 10) / 10;
      }
    }

    const thumbPath = path.join(UPLOAD_DIRS.thumbnails, thumbnailFilename);
    const thumbSeek = durationSec > 2 ? '1' : '0';
    const thumbRes = await this.runCommandCapture('ffmpeg', [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      thumbSeek,
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=480:-1',
      thumbPath,
    ]);

    return {
      durationSec,
      thumbnailUrl: thumbRes.ok ? `/uploads/thumbnails/${thumbnailFilename}` : undefined,
    };
  }

  private chooseEncoder(preference: StreamSettingsPublic['encoderPreference']): string {
    if (preference === 'cpu') return this.capabilities.cpuEncoder || 'libx264';
    if (preference === 'hardware' && this.capabilities.hardwareEncoders.length > 0) {
      return this.capabilities.hardwareEncoders[0];
    }
    if (this.capabilities.hardwareEncoders.length > 0) {
      return this.capabilities.hardwareEncoders[0];
    }
    return this.capabilities.cpuEncoder || 'libx264';
  }

  startStream(
    settings: StreamSettingsPublic,
    streamKey: string,
  ): { ok: boolean; error?: string; errorBn?: string } {
    // Prevent duplicate FFmpeg processes
    if (this.process) {
      return {
        ok: false,
        error: 'A live stream session is already running.',
        errorBn: 'একটি লাইভ স্ট্রিম ইতিমধ্যেই চলছে।',
      };
    }

    if (!this.capabilities.available) {
      this.setStatus({
        status: 'error',
        errorMessage: 'FFmpeg is not installed or missing from PATH on this computer.',
        errorMessageBn: 'এই কম্পিউটারে FFmpeg ইনস্টল করা নেই বা PATH-এ পাওয়া যায়নি।',
      });
      return {
        ok: false,
        error: this.status.errorMessage || undefined,
        errorBn: this.status.errorMessageBn || undefined,
      };
    }

    const urlCheck = validateRtmpsUrl(settings.rtmpsUrl);
    if (!urlCheck.valid) {
      return {
        ok: false,
        error: urlCheck.reason,
        errorBn: 'Facebook RTMPS URL সঠিক নয়। rtmps:// দিয়ে শুরু হওয়া URL দিন।',
      };
    }

    if (!streamKey || streamKey.trim().length < 4) {
      return {
        ok: false,
        error: 'Facebook Stream Key is required before going live.',
        errorBn: 'লাইভ শুরু করার আগে Facebook Stream Key প্রদান করুন।',
      };
    }

    const encoder = this.chooseEncoder(settings.encoderPreference);
    const targetUrl = buildRtmpsTargetUrl(settings.rtmpsUrl, streamKey);
    const args = buildFfmpegLiveStreamArgs({ settings, targetUrl, encoder });

    this.activeSecret = streamKey.trim();
    this.startedAtMs = Date.now();
    this.setStatus({
      status: 'connecting',
      errorMessage: null,
      errorMessageBn: null,
      encoderUsed: encoder,
      fps: 0,
      bitrateKbps: 0,
      droppedFrames: 0,
      framesEncoded: 0,
      durationSec: 0,
      startedAt: new Date(this.startedAtMs).toISOString(),
    });

    try {
      // Strictly shell: false so user values are never interpreted by a shell
      const proc = spawn('ffmpeg', args, { shell: false });
      this.process = proc;

      if (this.durationTimer) clearInterval(this.durationTimer);
      this.durationTimer = setInterval(() => {
        if (this.startedAtMs && this.process) {
          this.status.durationSec = Math.floor((Date.now() - this.startedAtMs) / 1000);
          this.emit('status', this.getStatus());
        }
      }, 1000);

      let stderrTail = '';

      proc.stderr.on('data', (chunk: Buffer) => {
        const sanitized = redactSecret(chunk.toString('utf8'), this.activeSecret);
        stderrTail = (stderrTail + sanitized).slice(-1200);

        const lines = sanitized.split(/\r|\n/);
        for (const line of lines) {
          const progress = parseFfmpegProgressLine(line);
          if (progress) {
            if (this.status.status === 'connecting') {
              this.status.status = 'live';
            }
            if (progress.fps !== undefined) this.status.fps = progress.fps;
            if (progress.bitrateKbps !== undefined) {
              this.status.bitrateKbps = progress.bitrateKbps;
            }
            if (progress.frames !== undefined) this.status.framesEncoded = progress.frames;
            if (progress.droppedFrames !== undefined) {
              this.status.droppedFrames = progress.droppedFrames;
            }
            this.emit('status', this.getStatus());
          }
        }
      });

      proc.stdin.on('error', () => {
        // Pipe closed by FFmpeg during exit or RTMPS failure; handled in 'close'
      });
      proc.stdin.on('drain', () => {
        this.stdinDraining = false;
      });

      proc.on('error', (err) => {
        const safeMsg = redactSecret(err.message, this.activeSecret);
        this.cleanupProcess();
        this.setStatus({
          status: 'error',
          errorMessage: `FFmpeg failed to start: ${safeMsg}`,
          errorMessageBn: 'FFmpeg চালু করতে ব্যর্থ হয়েছে। ইনস্টলেশন ও সেটিংস পরীক্ষা করুন।',
        });
      });

      proc.on('close', (code) => {
        const wasStopping = this.status.status === 'offline' || this.status.status === 'disconnected';
        const safeTail = redactSecret(stderrTail, this.activeSecret);
        this.cleanupProcess();

        if (!wasStopping && code !== 0 && code !== null) {
          let errorBn = 'Facebook RTMPS সংযোগ বিচ্ছিন্ন বা ব্যর্থ হয়েছে। Stream Key এবং ইন্টারনেট পরীক্ষা করুন।';
          let errorEn = 'RTMPS streaming ended unexpectedly.';
          if (/connection refused|timed out|failed to resolve|network/i.test(safeTail)) {
            errorBn = 'Facebook RTMPS সার্ভারে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
            errorEn = 'Could not connect to Facebook RTMPS server.';
          } else if (/invalid|unauthorized|403|forbidden|rejected/i.test(safeTail)) {
            errorBn = 'Facebook Stream Key অবৈধ বা মেয়াদোত্তীর্ণ। নতুন Stream Key দিয়ে চেষ্টা করুন।';
            errorEn = 'Facebook rejected the Stream Key.';
          }
          this.setStatus({
            status: 'error',
            errorMessage: errorEn,
            errorMessageBn: errorBn,
            fps: 0,
            bitrateKbps: 0,
          });
        } else {
          this.setStatus({
            status: 'offline',
            fps: 0,
            bitrateKbps: 0,
          });
        }
      });

      return { ok: true };
    } catch (err) {
      const safeMsg = redactSecret((err as Error).message, this.activeSecret);
      this.cleanupProcess();
      this.setStatus({
        status: 'error',
        errorMessage: safeMsg,
        errorMessageBn: 'স্ট্রিম শুরু করতে সমস্যা হয়েছে।',
      });
      return { ok: false, error: safeMsg };
    }
  }

  writeVideoChunk(chunk: Buffer): boolean {
    if (!this.process || !this.process.stdin.writable) return false;
    // Drop stale video frames under backpressure instead of queueing endlessly into 4GB RAM
    if (this.stdinDraining || this.process.stdin.writableLength > MAX_STDIN_BUFFER_BYTES) {
      this.status.droppedFrames += 1;
      return false;
    }
    try {
      const ok = this.process.stdin.write(chunk);
      if (!ok) this.stdinDraining = true;
      return ok;
    } catch {
      return false;
    }
  }

  stopStream(): void {
    const proc = this.process;
    this.setStatus({
      status: 'offline',
      errorMessage: null,
      errorMessageBn: null,
      fps: 0,
      bitrateKbps: 0,
    });

    if (!proc) {
      this.cleanupProcess();
      return;
    }

    try {
      proc.stdin.end();
    } catch {
      // Ignore already closed stdin
    }

    proc.kill('SIGTERM');
    const forceKill = setTimeout(() => {
      if (!proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }, 2500);
    forceKill.unref();

    this.cleanupProcess();
  }

  private cleanupProcess(): void {
    if (this.durationTimer) {
      clearInterval(this.durationTimer);
      this.durationTimer = null;
    }
    this.stdinDraining = false;
    this.process = null;
    this.activeSecret = null;
    this.startedAtMs = null;
  }

  private setStatus(partial: Partial<StreamRuntimeStatus>): void {
    this.status = {
      ...this.status,
      ...partial,
      ffmpegAvailable: this.capabilities.available,
    };
    this.emit('status', this.getStatus());
  }
}

export const ffmpegEngine = new FfmpegStreamingEngine();
