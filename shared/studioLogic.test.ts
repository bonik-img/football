import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyScoreMutation,
  buildCanvasFilterString,
  buildFfmpegLiveStreamArgs,
  buildFfmpegVideoFilter,
  buildRtmpsTargetUrl,
  clampAdPlacement,
  computeAdaptiveQuality,
  computeAutoBitrateStepDown,
  computeMatchClockSeconds,
  computeSafeCameraRect,
  evaluateHardwareWarnings,
  formatDuration,
  formatMatchClock,
  getQualityDimensions,
  getResolutionDimensions,
  getTemperatureOverlay,
  isIdentityFilter,
  isValidCameraSlot,
  maskStreamKey,
  parseCameraRoute,
  parseFfmpegProgressLine,
  parseMatchTimeInput,
  redactSecret,
  sanitizeFilename,
  transitionMatchClock,
  validateRtmpsUrl,
} from './studioLogic';
import {
  DEFAULT_CAMERA_FILTER,
  DEFAULT_LSHAPE_LAYOUTS,
  createInitialStudioState,
} from './presets';

test('16:9 output and camera resolutions return exact landscape dimensions', () => {
  assert.deepEqual(getResolutionDimensions('1920x1080'), { width: 1920, height: 1080 });
  assert.deepEqual(getResolutionDimensions('1280x720'), { width: 1280, height: 720 });
  assert.deepEqual(getQualityDimensions('1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(getQualityDimensions('720p'), { width: 1280, height: 720 });
  assert.deepEqual(getQualityDimensions('480p'), { width: 854, height: 480 });
});

test('parseCameraRoute and isValidCameraSlot enforce /cam1 through /cam6 strictly', () => {
  assert.equal(parseCameraRoute('/cam1'), 'cam1');
  assert.equal(parseCameraRoute('/CAM6/'), 'cam6');
  assert.equal(parseCameraRoute('/cam7'), null);
  assert.equal(parseCameraRoute('/cam0'), null);
  assert.equal(parseCameraRoute('/camera'), null);
  assert.equal(isValidCameraSlot('cam3'), true);
  assert.equal(isValidCameraSlot('cam9'), false);
});

test('isIdentityFilter and buildCanvasFilterString optimize neutral filter bypass', () => {
  assert.equal(isIdentityFilter(DEFAULT_CAMERA_FILTER), true);
  assert.equal(isIdentityFilter({ ...DEFAULT_CAMERA_FILTER, brightness: 110 }), false);

  const vivid = buildCanvasFilterString({
    ...DEFAULT_CAMERA_FILTER,
    brightness: 112,
    contrast: 120,
    saturation: 140,
    hue: 15,
    blur: 2.5,
    grayscale: 40,
    sharpness: 50,
  });
  assert.match(vivid, /brightness\(112%\)/);
  assert.match(vivid, /contrast\(128%\)/);
  assert.match(vivid, /blur\(2\.5px\)/);
  assert.match(vivid, /grayscale\(40%\)/);
});

test('getTemperatureOverlay returns warm, cool, or null', () => {
  assert.equal(getTemperatureOverlay(0), null);
  const warm = getTemperatureOverlay(30);
  assert.ok(warm && warm.color === '255, 154, 48' && warm.alpha > 0);
  const cool = getTemperatureOverlay(-30);
  assert.ok(cool && cool.color === '64, 156, 255' && cool.alpha > 0);
});

test('buildFfmpegVideoFilter generates valid 16:9 FFmpeg filtergraph', () => {
  const vf = buildFfmpegVideoFilter(
    { ...DEFAULT_CAMERA_FILTER, brightness: 115, contrast: 110, sharpness: 30 },
    1920,
    1080,
  );
  assert.match(vf, /scale=1920:1080/);
  assert.match(vf, /crop=1920:1080/);
  assert.match(vf, /eq=brightness=0\.15:contrast=1\.10/);
  assert.match(vf, /unsharp=/);
  assert.match(vf, /format=yuv420p$/);
});

test('computeAdaptiveQuality downgrades on congestion and upgrades when healthy', () => {
  const base = { mode: 'auto' as const, resolution: '1080p' as const, fps: 30 as const, bitrateKbps: 3000 };
  const severe = computeAdaptiveQuality(base, { packetLossPct: 6.5, rttMs: 310, bitrateKbps: 1400 });
  assert.equal(severe.reason, 'downgrade-severe');
  assert.equal(severe.next.resolution, '720p');
  assert.equal(severe.next.fps, 24);
  assert.ok(severe.next.bitrateKbps < base.bitrateKbps);

  const moderate = computeAdaptiveQuality(base, { packetLossPct: 3.1, rttMs: 120, bitrateKbps: 2200 });
  assert.equal(moderate.reason, 'downgrade-bitrate');
  assert.equal(moderate.next.resolution, '1080p');
  assert.ok(moderate.next.bitrateKbps < base.bitrateKbps);

  const manual = computeAdaptiveQuality(
    { ...base, mode: 'manual' },
    { packetLossPct: 12, rttMs: 500, bitrateKbps: 200 },
  );
  assert.equal(manual.reason, 'manual');
  assert.equal(manual.next.resolution, '1080p');
});

test('clampAdPlacement and computeSafeCameraRect work for 16:9 canvas', () => {
  const clamped = clampAdPlacement({
    ...DEFAULT_LSHAPE_LAYOUTS[0].leftAd,
    x: 92,
    y: -10,
    width: 30,
    height: 150,
    opacity: 2,
  });
  assert.equal(clamped.x, 70);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.height, 100);
  assert.equal(clamped.opacity, 1);

  const layout = DEFAULT_LSHAPE_LAYOUTS[0];
  const full = computeSafeCameraRect(1920, 1080, layout.leftAd, layout.bottomAd, 0);
  assert.deepEqual(full, { x: 0, y: 0, width: 1920, height: 1080 });

  const inset = computeSafeCameraRect(1920, 1080, layout.leftAd, layout.bottomAd, 1);
  assert.ok(inset.x > 300);
  assert.ok(inset.width < 1920);
  assert.ok(inset.height < 1080);
});

test('security helpers sanitize filenames, mask keys, and redact secrets', () => {
  assert.equal(sanitizeFilename('../../evil File Name!!.mp4'), 'evil-file-name.mp4');
  assert.equal(maskStreamKey('FB-1234567890-ABCD'), '••••••••ABCD');
  assert.equal(maskStreamKey(''), '');
  assert.equal(
    redactSecret('error pushing to rtmps://live/FB-SECRET-9999', 'FB-SECRET-9999'),
    'error pushing to rtmps://live/[REDACTED_STREAM_KEY]',
  );
});

test('buildFfmpegLiveStreamArgs uses Intel QSV low_power and libx264 ultrafast without forced stdin hwaccel', () => {
  const qsv = buildFfmpegLiveStreamArgs({
    settings: {
      rtmpsUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
      hasStreamKey: true,
      streamKeyPreview: '••••1234',
      resolution: '1280x720',
      fps: 30,
      videoBitrateKbps: 2800,
      audioBitrateKbps: 128,
      encoderPreference: 'auto',
      audio: {
        micEnabled: false,
        micDeviceId: 'default',
        micVolume: 80,
        masterVolume: 100,
        masterMuted: false,
        sourceMode: 'mixed',
        monitorEnabled: false,
      },
    },
    targetUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/TEST_KEY',
    encoder: 'h264_qsv',
  });
  assert.ok(!qsv.includes('-hwaccel'));
  assert.ok(qsv.includes('h264_qsv'));
  assert.ok(qsv.includes('-low_power'));
  assert.ok(qsv.some((a) => a.includes('1280:720')));

  const cpu = buildFfmpegLiveStreamArgs({
    settings: {
      rtmpsUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
      hasStreamKey: true,
      streamKeyPreview: '••••1234',
      resolution: '1280x720',
      fps: 30,
      videoBitrateKbps: 2800,
      audioBitrateKbps: 128,
      encoderPreference: 'cpu',
      audio: {
        micEnabled: false,
        micDeviceId: 'default',
        micVolume: 80,
        masterVolume: 100,
        masterMuted: false,
        sourceMode: 'mixed',
        monitorEnabled: false,
      },
    },
    targetUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/TEST_KEY',
    encoder: 'libx264',
  });
  assert.ok(!cpu.includes('-hwaccel'));
  assert.ok(cpu.includes('libx264'));
  assert.ok(cpu.includes('ultrafast'));
  assert.ok(cpu.includes('-threads') && cpu.includes('2'));
  assert.ok(cpu.some((a) => a.includes('1280:720')));
});

test('validateRtmpsUrl, parseFfmpegProgressLine, and formatDuration work accurately', () => {
  assert.equal(validateRtmpsUrl('rtmps://live-api-s.facebook.com:443/rtmp/').valid, true);
  assert.equal(validateRtmpsUrl('https://facebook.com').valid, false);
  assert.equal(
    buildRtmpsTargetUrl('rtmps://live-api-s.facebook.com:443/rtmp/', 'FB-9999'),
    'rtmps://live-api-s.facebook.com:443/rtmp/FB-9999',
  );
  assert.deepEqual(
    parseFfmpegProgressLine('frame= 145 fps= 29.8 bitrate=3355.4kbits/s drop=2'),
    { frames: 145, fps: 29.8, bitrateKbps: 3355.4, droppedFrames: 2 },
  );
  assert.equal(formatDuration(3665), '01:01:05');
});

test('match clock computes authoritative elapsed time, pauses, resumes, sets, and formats MM:SS', () => {
  const init = { status: 'paused' as const, baseSeconds: 0, startedAtMs: null, initialSeconds: 0 };
  const started = transitionMatchClock(init, { op: 'start', nowMs: 100_000 });
  assert.equal(started.status, 'running');
  assert.equal(formatMatchClock(computeMatchClockSeconds(started, 100_000 + 2447_000)), '40:47');

  const paused = transitionMatchClock(started, { op: 'pause', nowMs: 100_000 + 2447_000 });
  assert.equal(paused.status, 'paused');
  assert.equal(paused.baseSeconds, 2447);
  // Stays frozen while paused
  assert.equal(formatMatchClock(computeMatchClockSeconds(paused, 999_000_000)), '40:47');

  const resumed = transitionMatchClock(paused, { op: 'resume', nowMs: 500_000 });
  assert.equal(formatMatchClock(computeMatchClockSeconds(resumed, 513_000)), '41:00');

  const edited = transitionMatchClock(resumed, { op: 'set', seconds: 45 * 60 + 30, nowMs: 600_000 });
  assert.equal(formatMatchClock(computeMatchClockSeconds(edited, 600_000)), '45:30');
  assert.equal(edited.status, 'running');

  const reset = transitionMatchClock(edited, { op: 'reset' });
  assert.equal(reset.status, 'paused');
  assert.equal(reset.baseSeconds, 0);

  assert.equal(parseMatchTimeInput('40:47'), 2447);
  assert.equal(parseMatchTimeInput('90:00'), 5400);
  assert.equal(parseMatchTimeInput('12:75'), null);
  assert.equal(parseMatchTimeInput('-05:10'), null);
  assert.equal(parseMatchTimeInput('abc'), null);
});

test('applyScoreMutation handles individual, bulk add/subtract, manual set, reset, and rejects bad inputs', () => {
  const start = { homeScore: 2, awayScore: 1 };
  assert.deepEqual(
    applyScoreMutation(start, { op: 'add', side: 'home', amount: 3 }),
    { ok: true, homeScore: 5, awayScore: 1 },
  );
  assert.deepEqual(
    applyScoreMutation({ homeScore: 5, awayScore: 4 }, { op: 'subtract', side: 'home', amount: 3 }),
    { ok: true, homeScore: 2, awayScore: 4 },
  );
  // Clamps safely at zero on over-subtraction
  assert.deepEqual(
    applyScoreMutation({ homeScore: 1, awayScore: 0 }, { op: 'subtract', side: 'home', amount: 5 }),
    { ok: true, homeScore: 0, awayScore: 0 },
  );
  assert.deepEqual(
    applyScoreMutation(start, { op: 'set', homeScore: 3, awayScore: 2 }),
    { ok: true, homeScore: 3, awayScore: 2 },
  );
  assert.deepEqual(
    applyScoreMutation({ homeScore: 4, awayScore: 3 }, { op: 'reset' }),
    { ok: true, homeScore: 0, awayScore: 0 },
  );
  assert.equal(applyScoreMutation(start, { op: 'add', side: 'home', amount: -2 }).ok, false);
  assert.equal(applyScoreMutation(start, { op: 'add', side: 'away', amount: 1.5 }).ok, false);
  assert.equal(applyScoreMutation(start, { op: 'set', homeScore: -1, awayScore: 2 }).ok, false);
});

test('low-end PC defaults and automatic performance protection warnings match 4GB/i3 7th Gen target', () => {
  const init = createInitialStudioState();
  assert.equal(init.resolution, '1280x720');
  assert.equal(init.streamSettings.resolution, '1280x720');
  assert.equal(init.streamSettings.fps, 30);
  assert.equal(init.lowResourceMode, true);
  assert.equal(init.previewPaused, true);
  assert.equal(init.transitionType, 'cut');
  assert.equal(init.cameras[0].quality.resolution, '480p');
  assert.equal(init.cameras[0].quality.fps, 15);

  const warnings = evaluateHardwareWarnings({
    cpuUsagePct: 86,
    ramUsagePct: 89,
    ramTotalMb: 4096,
    cpuCores: 4,
    resolution: '1920x1080',
    fps: 60,
    connectedCameras: 3,
    droppedFrames: 22,
    streamStatus: 'live',
    ffmpegAvailable: true,
    verifiedHardwareEncoders: [],
  });
  assert.ok(warnings.some((w) => w.includes('CPU')));
  assert.ok(warnings.some((w) => w.includes('RAM')));
  assert.ok(warnings.some((w) => w.includes('1920×1080')));
  assert.ok(warnings.some((w) => w.includes('ultrafast')));
  assert.ok(warnings.some((w) => w.includes('3 cameras')));
  assert.ok(warnings.some((w) => w.includes('Dropped frames')));

  assert.equal(computeAutoBitrateStepDown(2800, 12), 2400);
  assert.equal(computeAutoBitrateStepDown(2800, 2), null);
  assert.equal(computeAutoBitrateStepDown(1200, 20), null);
});
