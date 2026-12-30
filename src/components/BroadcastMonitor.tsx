import React, { useEffect, useRef } from 'react';
import { DEFAULT_CAMERA_FILTER, DEFAULT_LSHAPE_LAYOUTS } from '../../shared/presets';
import { getResolutionDimensions } from '../../shared/studioLogic';
import { renderStudioFrame } from '../utils/compositor';
import { useStudio } from '../utils/studioContext';

interface BroadcastMonitorProps {
  mode: 'preview' | 'program';
  label?: string;
  className?: string;
  showHeader?: boolean;
  /** Optional canvas ref override; program monitor auto-binds to studio programCanvasRef */
  externalCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
}

function useCachedImage(url: string | undefined): React.MutableRefObject<HTMLImageElement | null> {
  const ref = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) {
      ref.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    img.onload = () => {
      ref.current = img;
    };
    ref.current = img;
  }, [url]);
  return ref;
}

export const BroadcastMonitor: React.FC<BroadcastMonitorProps> = ({
  mode,
  label,
  className = '',
  showHeader = true,
  externalCanvasRef,
}) => {
  const {
    state,
    streamStatus,
    cameraVideoEls,
    programCanvasRef,
    videoAdElRef,
    serverTimeOffsetRef,
  } = useStudio();
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const dims = getResolutionDimensions(state.resolution);
  const sceneId = mode === 'program' ? state.programSceneId : state.previewSceneId;
  const scene = state.scenes.find((s) => s.id === sceneId);
  const layout =
    state.layouts.find((l) => l.id === (scene?.layoutId || state.activeLayoutId)) ||
    state.layouts[0] ||
    DEFAULT_LSHAPE_LAYOUTS[0];

  const fallbackImgRef = useCachedImage(state.fallbackImageUrl);
  const logoImgRef = useCachedImage(state.logo.url);
  const leftAdImgRef = useCachedImage(layout?.leftAd.imageUrl);
  const bottomAdImgRef = useCachedImage(layout?.bottomAd.imageUrl);
  const fullScreenAdImgRef = useCachedImage(layout?.fullScreenAd.imageUrl);

  // Refs for smooth frame-loop animations without React re-renders at 60Hz
  const stateRef = useRef(state);
  stateRef.current = state;
  const streamStatusRef = useRef(streamStatus);
  streamStatusRef.current = streamStatus;

  const animRef = useRef({
    lShapeMorph: 0,
    fullScreenMorph: 0,
    transitionProgress: 1,
    lastCameraId: null as string | null,
    prevCameraVideo: null as HTMLVideoElement | null,
    prevCameraFilter: DEFAULT_CAMERA_FILTER,
    transitionStartedAt: 0,
    lastFrameTime: 0,
    lastRenderTime: 0,
  });

  useEffect(() => {
    const canvas = localCanvasRef.current;
    if (!canvas) return;
    if (mode === 'program') {
      programCanvasRef.current = canvas;
    }
    if (externalCanvasRef) {
      externalCanvasRef.current = canvas;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isPaused = mode === 'preview' && state.previewPaused;
    if (isPaused) {
      return undefined;
    }

    let rafId = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);

      const s = stateRef.current;
      const isLiveStreaming =
        streamStatusRef.current.status === 'live' ||
        streamStatusRef.current.status === 'connecting';

      // Frame pacing: full stream FPS on air; lightweight 15fps idle or 4fps in Low Resource Mode
      const targetFps =
        mode === 'program' && isLiveStreaming
          ? Math.max(24, s.streamSettings.fps)
          : s.lowResourceMode
            ? 4
            : 15;
      const targetIntervalMs = 1000 / targetFps;
      if (now - animRef.current.lastRenderTime < targetIntervalMs) {
        return;
      }
      animRef.current.lastRenderTime = now;

      const dt = animRef.current.lastFrameTime
        ? Math.min(0.1, (now - animRef.current.lastFrameTime) / 1000)
        : 0.04;
      animRef.current.lastFrameTime = now;

      const curSceneId = mode === 'program' ? s.programSceneId : s.previewSceneId;
      const curScene = s.scenes.find((sc) => sc.id === curSceneId);
      const curLayout =
        s.layouts.find((l) => l.id === (curScene?.layoutId || s.activeLayoutId)) ||
        s.layouts[0] ||
        DEFAULT_LSHAPE_LAYOUTS[0];

      const camId = mode === 'program' ? s.programCameraId : s.previewCameraId;
      const camera =
        s.cameras.find((c) => c.id === camId) ||
        s.cameras.find((c) => c.status === 'connected') ||
        null;

      const resolvedCamId = camera?.id || null;
      if (resolvedCamId !== animRef.current.lastCameraId) {
        if (animRef.current.lastCameraId) {
          const prevVid = cameraVideoEls.current.get(animRef.current.lastCameraId) || null;
          const prevCam = s.cameras.find((c) => c.id === animRef.current.lastCameraId);
          animRef.current.prevCameraVideo = prevVid;
          animRef.current.prevCameraFilter = prevCam?.filter || DEFAULT_CAMERA_FILTER;
        }
        animRef.current.lastCameraId = resolvedCamId;
        animRef.current.transitionStartedAt = now;
        animRef.current.transitionProgress =
          s.transitionType === 'cut' || s.lowResourceMode ? 1 : 0;
      }

      if (animRef.current.transitionProgress < 1) {
        const dur = Math.max(80, s.transitionDurationMs || 280);
        animRef.current.transitionProgress = s.lowResourceMode
          ? 1
          : Math.min(1, (now - animRef.current.transitionStartedAt) / dur);
      } else if (animRef.current.prevCameraVideo) {
        // Release old camera video reference immediately after transition completes
        animRef.current.prevCameraVideo = null;
      }

      // Smooth L-Shape <-> Full-Screen morphing (instant in Low Resource Mode)
      const desiredAdMode = mode === 'program' ? s.adMode : curScene?.adMode || s.adMode;
      const targetL = desiredAdMode === 'l-shape' ? 1 : 0;
      const targetFS = desiredAdMode === 'full-screen' ? 1 : 0;
      if (s.lowResourceMode) {
        animRef.current.lShapeMorph = targetL;
        animRef.current.fullScreenMorph = targetFS;
      } else {
        const morphSpeed = 5.2;
        animRef.current.lShapeMorph +=
          (targetL - animRef.current.lShapeMorph) * Math.min(1, dt * morphSpeed);
        animRef.current.fullScreenMorph +=
          (targetFS - animRef.current.fullScreenMorph) * Math.min(1, dt * morphSpeed);
      }

      const camVideo = camera ? cameraVideoEls.current.get(camera.id) || null : null;
      const videoAdActive =
        mode === 'program' &&
        s.videoPlayback.status !== 'stopped' &&
        Boolean(s.videoPlayback.activeVideoId);

      // Single full-res pipeline only for live Program output; lightweight 16:9 backing canvases otherwise
      const outDims = getResolutionDimensions(s.resolution);
      let targetW = 480;
      let targetH = 270;
      if (mode === 'program' && isLiveStreaming) {
        targetW = outDims.width;
        targetH = outDims.height;
      } else if (mode === 'program') {
        targetW = s.lowResourceMode ? 426 : 640;
        targetH = s.lowResourceMode ? 240 : 360;
      } else {
        targetW = s.lowResourceMode ? 320 : 480;
        targetH = s.lowResourceMode ? 180 : 270;
      }

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      renderStudioFrame(ctx, {
        width: canvas.width,
        height: canvas.height,
        mode,
        cameraVideo: camVideo,
        cameraConnected: Boolean(camera && camera.status === 'connected'),
        cameraFilter: camera?.filter || DEFAULT_CAMERA_FILTER,
        cameraName: camera?.name || 'No Camera',
        fallbackImage: fallbackImgRef.current,
        scoreboard: s.scoreboard,
        showScoreboard: curScene ? curScene.showScoreboard : s.scoreboard.enabled,
        logo: s.logo,
        logoImage: logoImgRef.current,
        showLogo: curScene ? curScene.showLogo : s.logo.enabled,
        adMode: desiredAdMode,
        layout: curLayout,
        leftAdImage: leftAdImgRef.current,
        bottomAdImage: bottomAdImgRef.current,
        fullScreenAdImage: fullScreenAdImgRef.current,
        ticker: s.ticker,
        showTicker: curScene ? curScene.showTicker : s.ticker.enabled,
        videoAdElement: videoAdElRef.current,
        videoAdActive,
        bgColor: curScene?.bgColor || '#0b0e11',
        timestampMs: now,
        wallClockMs: Date.now(),
        serverTimeOffsetMs: serverTimeOffsetRef.current,
        transitionProgress: animRef.current.transitionProgress,
        transitionType: s.transitionType,
        previousCameraVideo: animRef.current.prevCameraVideo,
        previousCameraFilter: animRef.current.prevCameraFilter,
        lShapeMorphProgress: animRef.current.lShapeMorph,
        fullScreenMorphProgress: animRef.current.fullScreenMorph,
        lowResourceMode: s.lowResourceMode,
      });
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      if (mode === 'program' && programCanvasRef.current === canvas) {
        programCanvasRef.current = null;
      }
    };
  }, [
    bottomAdImgRef,
    cameraVideoEls,
    externalCanvasRef,
    fallbackImgRef,
    fullScreenAdImgRef,
    leftAdImgRef,
    logoImgRef,
    mode,
    programCanvasRef,
    serverTimeOffsetRef,
    state.previewPaused,
    videoAdElRef,
  ]);

  const isProgram = mode === 'program';
  const isPausedPreview = !isProgram && state.previewPaused;

  return (
    <div className={`flex flex-col ${className}`}>
      {showHeader && (
        <div className="flex items-center justify-between mb-2 px-0.5 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`text-xs font-semibold tracking-wider uppercase truncate ${
                isProgram ? 'text-red-400' : 'text-amber-400'
              }`}
            >
              {label || (isProgram ? 'Program Output' : 'Preview Monitor')}
            </span>
            {state.lowResourceMode && !isProgram && (
              <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap">
                Low Res
              </span>
            )}
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
            {dims.width}×{dims.height} · 16:9
          </span>
        </div>
      )}
      <div
        className={`relative w-full aspect-video bg-[#07090C] rounded-lg overflow-hidden border ${
          isProgram ? 'border-red-500/45' : 'border-[#252D3A]'
        }`}
      >
        <canvas
          ref={localCanvasRef}
          data-testid={`monitor-canvas-${mode}`}
          className="w-full h-full block object-contain"
        />
        {isPausedPreview && (
          <div className="absolute inset-0 bg-[#07090C]/85 flex flex-col items-center justify-center text-center p-4">
            <p className="text-xs font-semibold tracking-wider uppercase text-amber-400">
              Preview Paused
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              CPU/GPU saved — Program live output stays active
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
