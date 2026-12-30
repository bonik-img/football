import type {
  AdDisplayMode,
  AdPlacement,
  CameraFilterSettings,
  LShapeLayout,
  LogoConfig,
  ScoreboardConfig,
  TickerConfig,
  TransitionType,
} from '../../shared/types';
import {
  DEFAULT_LSHAPE_LAYOUTS,
} from '../../shared/presets';
import {
  buildCanvasFilterString,
  computeMatchClockSeconds,
  computeSafeCameraRect,
  formatMatchClock,
  getTemperatureOverlay,
  isIdentityFilter,
} from '../../shared/studioLogic';

export interface RenderFrameInput {
  width: number;
  height: number;
  mode: 'preview' | 'program';
  cameraVideo: HTMLVideoElement | null;
  cameraConnected: boolean;
  cameraFilter: CameraFilterSettings;
  cameraName: string;
  fallbackImage: HTMLImageElement | null;
  scoreboard: ScoreboardConfig;
  showScoreboard: boolean;
  logo: LogoConfig;
  logoImage: HTMLImageElement | null;
  showLogo: boolean;
  adMode: AdDisplayMode;
  layout: LShapeLayout | undefined;
  leftAdImage: HTMLImageElement | null;
  bottomAdImage: HTMLImageElement | null;
  fullScreenAdImage: HTMLImageElement | null;
  ticker: TickerConfig;
  showTicker: boolean;
  videoAdElement: HTMLVideoElement | null;
  videoAdActive: boolean;
  bgColor: string;
  timestampMs: number;
  wallClockMs: number; // Date.now() for authoritative match clock
  serverTimeOffsetMs?: number; // serverTimeMs - Date.now()
  // Transition state managed per monitor instance
  transitionProgress: number; // 0 to 1
  transitionType: TransitionType;
  previousCameraVideo: HTMLVideoElement | null;
  previousCameraFilter: CameraFilterSettings;
  lShapeMorphProgress: number; // 0 = hidden, 1 = L-shape active
  fullScreenMorphProgress: number; // 0 = L-shape/camera, 1 = full-screen ad
  lowResourceMode?: boolean;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const sw =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const sh =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!sw || !sh || dw <= 0 || dh <= 0) return;

  const sRatio = sw / sh;
  const dRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let cropW = sw;
  let cropH = sh;

  if (sRatio > dRatio) {
    cropW = sh * dRatio;
    sx = (sw - cropW) / 2;
  } else {
    cropH = sw / dRatio;
    sy = (sh - cropH) / 2;
  }
  ctx.drawImage(source, sx, sy, cropW, cropH, dx, dy, dw, dh);
}

function drawContain(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const sw = source.naturalWidth;
  const sh = source.naturalHeight;
  if (!sw || !sh || dw <= 0 || dh <= 0) return;
  const scale = Math.min(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  ctx.drawImage(source, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
}

function drawFilteredCameraSource(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  fallbackImage: HTMLImageElement | null,
  filter: CameraFilterSettings,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
  isLiveConnected: boolean,
  cameraName: string,
  lowResourceMode: boolean,
) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const useLiveVideo =
    isLiveConnected && video && video.readyState >= 2 && video.videoWidth > 0;

  // Real Canvas2D filter baked into both Preview AND Final Live Output (skip when neutral)
  ctx.filter =
    useLiveVideo && !isIdentityFilter(filter) ? buildCanvasFilterString(filter) : 'none';

  if (useLiveVideo && video) {
    drawCover(ctx, video, x, y, w, h);
  } else if (fallbackImage && fallbackImage.complete && fallbackImage.naturalWidth > 0) {
    drawCover(ctx, fallbackImage, x, y, w, h);
    // Subtle dark scrim so standby overlay label stays readable
    ctx.filter = 'none';
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(11,14,17,0.45)');
    grad.addColorStop(0.5, 'rgba(11,14,17,0.22)');
    grad.addColorStop(1, 'rgba(11,14,17,0.62)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
  } else {
    ctx.filter = 'none';
    const bgGrad = ctx.createLinearGradient(0, y, 0, y + h);
    bgGrad.addColorStop(0, '#0f1722');
    bgGrad.addColorStop(1, '#092216');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(x, y, w, h);
  }

  // Temperature tint overlay applied directly onto frame
  ctx.filter = 'none';
  if (useLiveVideo) {
    const tint = getTemperatureOverlay(filter.temperature);
    if (tint) {
      ctx.fillStyle = `rgba(${tint.color}, ${tint.alpha.toFixed(3)})`;
      ctx.fillRect(x, y, w, h);
    }
  } else {
    // Clean minimal standby text only when no phone camera is connected
    const scale = w / 1920;
    const labelY = y + h * 0.5;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!lowResourceMode) {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = Math.max(4, 10 * scale);
    }
    ctx.fillStyle = 'rgba(248,250,252,0.96)';
    ctx.font = `600 ${Math.max(13, Math.round(52 * scale))}px "Barlow Condensed", sans-serif`;
    ctx.fillText(cameraName ? `${cameraName} — Standby` : 'No Camera Connected', x + w / 2, labelY - Math.max(10, 22 * scale));
    ctx.fillStyle = 'rgba(226,232,240,0.9)';
    ctx.font = `400 ${Math.max(10, Math.round(28 * scale))}px "DM Sans", sans-serif`;
    ctx.fillText('Scan QR or open /cam1 – /cam6', x + w / 2, labelY + Math.max(10, 24 * scale));
    if (!lowResourceMode) ctx.shadowBlur = 0;
  }

  ctx.restore();
}

function drawAdPlacement(
  ctx: CanvasRenderingContext2D,
  placement: AdPlacement,
  image: HTMLImageElement | null,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number,
  slideOffsetX = 0,
  slideOffsetY = 0,
  alphaMul = 1,
) {
  if (!placement.visible || alphaMul <= 0.01) return;
  const x = (placement.x / 100) * canvasWidth + slideOffsetX;
  const y = (placement.y / 100) * canvasHeight + slideOffsetY;
  const w = (placement.width / 100) * canvasWidth;
  const h = (placement.height / 100) * canvasHeight;
  const r = placement.borderRadius * scaleFactor;
  const border = placement.borderWidth * scaleFactor;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, placement.opacity * alphaMul));
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();

  if (image && image.complete && image.naturalWidth > 0) {
    drawCover(ctx, image, x, y, w, h);
  } else {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#181e27');
    grad.addColorStop(1, '#261a10');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#f59e0b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.max(11, Math.round(28 * scaleFactor))}px "Barlow Condensed", sans-serif`;
    ctx.fillText(placement.name, x + w / 2, y + h / 2);
  }
  ctx.restore();

  if (border > 0.25) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, placement.opacity * alphaMul));
    ctx.strokeStyle = placement.borderColor || '#f59e0b';
    ctx.lineWidth = border;
    drawRoundedRectPath(ctx, x + border / 2, y + border / 2, w - border, h - border, r);
    ctx.stroke();
    ctx.restore();
  }
}

function drawScoreboard(
  ctx: CanvasRenderingContext2D,
  scoreboard: ScoreboardConfig,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number,
  wallClockMs: number,
  serverTimeOffsetMs: number,
  xShift: number,
  lowResourceMode: boolean,
) {
  const x = (scoreboard.x / 100) * canvasWidth + xShift;
  const y = (scoreboard.y / 100) * canvasHeight;
  const w = Math.max(120 * scaleFactor, scoreboard.width * scaleFactor);
  const h = Math.max(24 * scaleFactor, scoreboard.height * scaleFactor);
  const r = Math.max(0, scoreboard.borderRadius * scaleFactor);

  // Horizontal broadcast bug layout: [ 40:47 ] | [Bar ESP] [ 2 - 1 ] [BRA Bar]
  const timerW = w * 0.23;
  const homeW = w * 0.26;
  const scoreW = w * 0.25;
  const awayW = w - timerW - homeW - scoreW;
  const barW = Math.max(3, 8 * scaleFactor);

  const timerX = x;
  const homeX = timerX + timerW;
  const scoreX = homeX + homeW;
  const awayX = scoreX + scoreW;

  const clockSeconds = computeMatchClockSeconds(
    scoreboard.clock,
    wallClockMs + serverTimeOffsetMs,
  );
  const clockText = formatMatchClock(clockSeconds);
  const homeCode = (scoreboard.homeShortName || 'HOM').toUpperCase().slice(0, 6);
  const awayCode = (scoreboard.awayShortName || 'AWY').toUpperCase().slice(0, 6);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, scoreboard.opacity));

  // Skip shadowBlur in Low Resource Mode to reduce Intel HD Graphics fill cost
  if (!lowResourceMode) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = Math.max(2, 12 * scaleFactor);
    ctx.shadowOffsetY = Math.max(1, 3 * scaleFactor);
  }
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = scoreboard.bgColor || '#111827';
  ctx.fill();
  if (!lowResourceMode) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  // Clip all inner cells strictly inside rounded container
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();

  // 1. Timer cell background (left)
  ctx.fillStyle = scoreboard.timerBgColor || '#090D14';
  ctx.fillRect(timerX, y, timerW, h);

  // 2. Home & Away team backgrounds
  ctx.fillStyle = scoreboard.bgColor || '#111827';
  ctx.fillRect(homeX, y, homeW, h);
  ctx.fillRect(awayX, y, awayW, h);

  // 3. Center score cell background
  ctx.fillStyle = scoreboard.scoreBgColor || '#1F2937';
  ctx.fillRect(scoreX, y, scoreW, h);

  // 4. Compact team color indicator bars
  ctx.fillStyle = scoreboard.homeColor || '#DC2626';
  ctx.fillRect(homeX, y, barW, h);

  ctx.fillStyle = scoreboard.awayColor || '#FACC15';
  ctx.fillRect(awayX + awayW - barW, y, barW, h);

  // 5. Crisp vertical divider hairlines
  const dividerW = Math.max(1, 1.5 * scaleFactor);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(homeX - dividerW * 0.5, y, dividerW, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(scoreX - dividerW * 0.5, y, dividerW, h);
  ctx.fillRect(awayX - dividerW * 0.5, y, dividerW, h);

  // 6. Typography — scaled proportionally to scoreboard height and 16:9 canvas
  const textY = y + h * 0.5 + 0.5 * scaleFactor;
  const maxTextH = h * 0.66;
  const teamFontPx = Math.max(
    8,
    Math.min(maxTextH, Math.round((scoreboard.fontSize || 30) * scaleFactor)),
  );
  const timerFontPx = Math.max(
    8,
    Math.min(maxTextH * 0.92, Math.round(((scoreboard.fontSize || 30) - 2) * scaleFactor)),
  );
  const scoreFontPx = Math.max(
    9,
    Math.min(h * 0.72, Math.round((scoreboard.scoreSize || 34) * scaleFactor)),
  );

  // Timer readout (MM:SS)
  ctx.fillStyle = scoreboard.textColor || '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${timerFontPx}px "JetBrains Mono", "DM Sans", monospace`;
  ctx.fillText(clockText, timerX + timerW / 2, textY, timerW - 8 * scaleFactor);

  // Home team short name
  ctx.font = `700 ${teamFontPx}px "Barlow Condensed", "DM Sans", sans-serif`;
  ctx.fillText(
    homeCode,
    homeX + barW + (homeW - barW) / 2,
    textY,
    homeW - barW - 8 * scaleFactor,
  );

  // Center score (Home - Away) — no goal bounce/animation
  ctx.font = `700 ${scoreFontPx}px "Barlow Condensed", "DM Sans", sans-serif`;
  const scoreText = `${scoreboard.homeScore}  -  ${scoreboard.awayScore}`;
  ctx.fillText(scoreText, scoreX + scoreW / 2, textY, scoreW - 8 * scaleFactor);

  // Away team short name
  ctx.font = `700 ${teamFontPx}px "Barlow Condensed", "DM Sans", sans-serif`;
  ctx.fillText(
    awayCode,
    awayX + (awayW - barW) / 2,
    textY,
    awayW - barW - 8 * scaleFactor,
  );

  ctx.restore();

  // Outer crisp hairline border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.stroke();

  ctx.restore();
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  logo: LogoConfig,
  image: HTMLImageElement | null,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number,
  timestampMs: number,
  lowResourceMode: boolean,
) {
  if (!logo.enabled) return;
  const x = (logo.x / 100) * canvasWidth;
  const y = (logo.y / 100) * canvasHeight;
  const w = logo.width * scaleFactor;
  const h = logo.height * scaleFactor;
  const r = logo.borderRadius * scaleFactor;

  let animScale = 1;
  let animY = 0;
  let animAlpha = 1;

  if (!lowResourceMode) {
    if (logo.animation === 'pulse') {
      animScale = 1 + Math.sin(timestampMs / 650) * 0.04;
    } else if (logo.animation === 'float') {
      animY = Math.sin(timestampMs / 900) * 8 * scaleFactor;
    } else if (logo.animation === 'fade') {
      animAlpha = 0.72 + (Math.sin(timestampMs / 800) + 1) * 0.14;
    }
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, logo.opacity * animAlpha));
  ctx.translate(x + w / 2, y + h / 2 + animY);
  ctx.scale(animScale, animScale);
  ctx.translate(-(x + w / 2), -(y + h / 2));

  if (logo.bgColor && logo.bgColor !== 'transparent') {
    drawRoundedRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = logo.bgColor;
    ctx.fill();
  }

  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();

  if (image && image.complete && image.naturalWidth > 0) {
    drawContain(ctx, image, x, y, w, h);
  }
  ctx.restore();
}

function drawTicker(
  ctx: CanvasRenderingContext2D,
  ticker: TickerConfig,
  canvasWidth: number,
  canvasHeight: number,
  scaleFactor: number,
  timestampMs: number,
  bottomAdActiveHeightPx: number,
) {
  if (!ticker.enabled) return;
  const joined = ticker.messages
    .map((m) => m.trim())
    .filter(Boolean)
    .join('   •   ');
  if (!joined) return;

  const fontSize = Math.max(10, Math.round(ticker.fontSize * scaleFactor));
  const padY = Math.round(ticker.paddingY * scaleFactor);
  const padX = Math.round(ticker.paddingX * scaleFactor);
  const barHeight = fontSize + padY * 2;

  let y = canvasHeight - barHeight;
  if (ticker.position === 'top') {
    y = 0;
  } else if (ticker.position === 'above-ad') {
    y = Math.max(0, canvasHeight - bottomAdActiveHeightPx - barHeight);
  }

  ctx.save();
  ctx.fillStyle = ticker.bgColor || '#12161C';
  ctx.fillRect(0, y, canvasWidth, barHeight);

  // Subtle amber top hairline
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, y, canvasWidth, Math.max(2, 3 * scaleFactor));

  ctx.beginPath();
  ctx.rect(padX, y, Math.max(0, canvasWidth - padX * 2), barHeight);
  ctx.clip();

  ctx.font = `600 ${fontSize}px "${ticker.fontFamily || 'DM Sans'}", sans-serif`;
  ctx.fillStyle = ticker.textColor || '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const gap = 80 * scaleFactor;
  const textWidth = ctx.measureText(joined).width + gap;
  const pxPerSec = Math.max(20, ticker.speed) * scaleFactor;
  const offset = ((timestampMs / 1000) * pxPerSec) % textWidth;
  const startX =
    ticker.direction === 'right'
      ? padX + offset - textWidth
      : padX - offset;

  const textY = y + barHeight / 2 + 1;
  for (let drawX = startX; drawX < canvasWidth + textWidth; drawX += textWidth) {
    ctx.fillText(joined, drawX, textY);
  }

  ctx.restore();
}

/**
 * Single Unified Rendering Engine used identically by BOTH
 * Preview Monitor and Program Live Output (Canvas -> MediaRecorder -> FFmpeg -> RTMPS).
 */
export function renderStudioFrame(
  ctx: CanvasRenderingContext2D,
  input: RenderFrameInput,
): void {
  const { width, height } = input;
  const scaleFactor = width / 1920;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = input.bgColor || '#0b0e11';
  ctx.fillRect(0, 0, width, height);

  // 1. Video Advertisement FULL-SCREEN TAKEOVER
  // Strictly hides camera, scoreboard, logo, L-shape ad, and live ticker!
  if (
    input.videoAdActive &&
    input.videoAdElement &&
    input.videoAdElement.readyState >= 2
  ) {
    drawCover(ctx, input.videoAdElement, 0, 0, width, height);
    return;
  }

  const activeLayout = input.layout || DEFAULT_LSHAPE_LAYOUTS[0];
  const lMorph = input.lShapeMorphProgress;
  const fsMorph = input.fullScreenMorphProgress;

  // 2. Compute safe camera viewport inset so pitch stays visible inside L-Shape
  const camRect = computeSafeCameraRect(
    width,
    height,
    activeLayout.leftAd,
    activeLayout.bottomAd,
    lMorph * (1 - fsMorph),
  );

  // 3. Draw Camera Layer with smooth Cut/Fade/Smooth transition
  if (
    input.transitionProgress < 1 &&
    input.transitionType !== 'cut' &&
    input.previousCameraVideo &&
    input.previousCameraVideo.readyState >= 2
  ) {
    drawFilteredCameraSource(
      ctx,
      input.previousCameraVideo,
      input.fallbackImage,
      input.previousCameraFilter,
      camRect.x,
      camRect.y,
      camRect.width,
      camRect.height,
      1,
      true,
      '',
      Boolean(input.lowResourceMode),
    );
    drawFilteredCameraSource(
      ctx,
      input.cameraVideo,
      input.fallbackImage,
      input.cameraFilter,
      camRect.x,
      camRect.y,
      camRect.width,
      camRect.height,
      input.transitionProgress,
      input.cameraConnected,
      input.cameraName,
      Boolean(input.lowResourceMode),
    );
  } else {
    drawFilteredCameraSource(
      ctx,
      input.cameraVideo,
      input.fallbackImage,
      input.cameraFilter,
      camRect.x,
      camRect.y,
      camRect.width,
      camRect.height,
      1,
      input.cameraConnected,
      input.cameraName,
      Boolean(input.lowResourceMode),
    );
  }

  // 4. L-Shape Advertisements (left vertical + bottom horizontal) with smooth slide
  if (lMorph > 0.01 && fsMorph < 0.99) {
    const adAlpha = lMorph * (1 - fsMorph);
    const leftSlide = -(1 - lMorph) * (activeLayout.leftAd.width / 100) * width;
    const bottomSlide = (1 - lMorph) * (activeLayout.bottomAd.height / 100) * height;

    drawAdPlacement(
      ctx,
      activeLayout.leftAd,
      input.leftAdImage,
      width,
      height,
      scaleFactor,
      leftSlide,
      0,
      adAlpha,
    );
    drawAdPlacement(
      ctx,
      activeLayout.bottomAd,
      input.bottomAdImage,
      width,
      height,
      scaleFactor,
      0,
      bottomSlide,
      adAlpha,
    );
  }

  // 5. Full-Screen Advertisement Smooth Morph Overlay
  if (fsMorph > 0.01) {
    const ease = fsMorph * fsMorph * (3 - 2 * fsMorph);
    ctx.save();
    ctx.globalAlpha = ease;
    const scale = 0.92 + ease * 0.08;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
    drawAdPlacement(
      ctx,
      { ...activeLayout.fullScreenAd, x: 0, y: 0, width: 100, height: 100, visible: true },
      input.fullScreenAdImage,
      width,
      height,
      scaleFactor,
      0,
      0,
      1,
    );
    ctx.restore();
  }

  // Hide overlays smoothly when full-screen ad takes over
  if (fsMorph < 0.85) {
    const overlayOpacityMul = 1 - fsMorph;
    ctx.save();
    ctx.globalAlpha = overlayOpacityMul;

    // 6. Scoreboard (LEFT side) — shifts cleanly past left vertical ad if overlapping
    if (input.showScoreboard && input.scoreboard.enabled) {
      const leftAdEdgePx =
        lMorph > 0.01 && activeLayout.leftAd.visible && activeLayout.leftAd.x <= 5
          ? (activeLayout.leftAd.width / 100) * width * lMorph
          : 0;
      const desiredX = (input.scoreboard.x / 100) * width;
      const safeShift = desiredX < leftAdEdgePx + 14 * scaleFactor
        ? leftAdEdgePx + 14 * scaleFactor - desiredX
        : 0;
      drawScoreboard(
        ctx,
        input.scoreboard,
        width,
        height,
        scaleFactor,
        input.wallClockMs,
        input.serverTimeOffsetMs ?? 0,
        safeShift,
        Boolean(input.lowResourceMode),
      );
    }

    // 7. Custom PNG Logo (RIGHT side)
    if (input.showLogo && input.logo.enabled) {
      drawLogo(
        ctx,
        input.logo,
        input.logoImage,
        width,
        height,
        scaleFactor,
        input.timestampMs,
        Boolean(input.lowResourceMode),
      );
    }

    // 8. Live Scrolling Ticker
    if (input.showTicker && input.ticker.enabled) {
      const bottomAdPx =
        lMorph > 0.01 && activeLayout.bottomAd.visible
          ? (activeLayout.bottomAd.height / 100) * height * lMorph
          : 0;
      drawTicker(
        ctx,
        input.ticker,
        width,
        height,
        scaleFactor,
        input.timestampMs,
        bottomAdPx,
      );
    }

    ctx.restore();
  }
}
