/**
 * Real Web Audio API mixer for combining PC Microphone,
 * connected Phone Camera audio tracks, and Video Ad audio
 * into a single destination stream sent to Facebook Live FFmpeg output.
 */
export class StudioAudioMixer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGain: GainNode | null = null;
  private cameraSources = new Map<
    string,
    { source: MediaStreamAudioSourceNode; gain: GainNode }
  >();
  private levelBuffer = new Uint8Array(64);

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.destination = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.destination);
      this.levelBuffer = new Uint8Array(this.analyser.frequencyBinCount);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  getMixedStream(): MediaStream {
    this.ensureContext();
    return this.destination!.stream;
  }

  setMaster(volumePct: number, muted: boolean, monitor: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const gainValue = muted ? 0 : Math.max(0, Math.min(1.5, volumePct / 100));
    this.masterGain.gain.setTargetAtTime(gainValue, this.ctx.currentTime, 0.03);
    try {
      this.masterGain.disconnect(this.ctx.destination);
    } catch {
      // Not connected
    }
    if (monitor && !muted) {
      this.masterGain.connect(this.ctx.destination);
    }
  }

  async setMicrophone(enabled: boolean, deviceId: string, volumePct: number): Promise<void> {
    if (!enabled) {
      if (this.micSource) {
        this.micSource.disconnect();
        this.micSource = null;
      }
      if (this.micGain) {
        this.micGain.disconnect();
        this.micGain = null;
      }
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!this.micStream) {
      const audioConstraint: MediaTrackConstraints =
        deviceId && deviceId !== 'default'
          ? { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.micGain = ctx.createGain();
      this.micSource.connect(this.micGain);
      this.micGain.connect(this.masterGain!);
    }
    if (this.micGain) {
      this.micGain.gain.setTargetAtTime(
        Math.max(0, Math.min(1.5, volumePct / 100)),
        ctx.currentTime,
        0.03,
      );
    }
  }

  syncCameraStream(cameraId: string, stream: MediaStream | null, enabled: boolean, volumePct: number): void {
    const existing = this.cameraSources.get(cameraId);
    if (!stream || stream.getAudioTracks().length === 0) {
      if (existing) {
        existing.source.disconnect();
        existing.gain.disconnect();
        this.cameraSources.delete(cameraId);
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!existing) {
      const audioOnly = new MediaStream(stream.getAudioTracks());
      const source = ctx.createMediaStreamSource(audioOnly);
      const gain = ctx.createGain();
      source.connect(gain);
      gain.connect(this.masterGain!);
      gain.gain.value = enabled ? volumePct / 100 : 0;
      this.cameraSources.set(cameraId, { source, gain });
    } else {
      existing.gain.gain.setTargetAtTime(
        enabled ? Math.max(0, Math.min(1.5, volumePct / 100)) : 0,
        ctx.currentTime,
        0.03,
      );
    }
  }

  getLevel(): number {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.levelBuffer);
    let sum = 0;
    for (let i = 0; i < this.levelBuffer.length; i += 1) {
      sum += this.levelBuffer[i];
    }
    const avg = sum / (this.levelBuffer.length || 1);
    return Math.min(100, Math.round((avg / 255) * 140));
  }

  dispose(): void {
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.cameraSources.forEach(({ source, gain }) => {
      source.disconnect();
      gain.disconnect();
    });
    this.cameraSources.clear();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const studioAudioMixer = new StudioAudioMixer();
