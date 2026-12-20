import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Square,
  VideoOff,
} from 'lucide-react';
import type { MotionFrame } from '@/src/types/motion';
import { SKELETON_CONNECTIONS } from '@/src/data/skeletonTopology';
import { indexLandmarks } from '@/src/utils/landmarks';
import { PREVIEW_SEQUENCES } from '@/src/data/previewMotions';
import { apiClient } from '@/src/services/apiClient';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { canCaptureLive, useStudioStore } from '@/src/stores/useStudioStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Tooltip } from '@/src/components/ui/tooltip';

interface CameraFeedViewportProps {
  frame: MotionFrame | null;
}

export const CameraFeedViewport: React.FC<CameraFeedViewportProps> = ({ frame }) => {
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const liveCaptureAvailable = useStudioStore(canCaptureLive);
  const backendError = useStudioStore((s) => s.backendError);
  const availableDevices = useStudioStore((s) => s.availableDevices);
  const liveSessionId = useStudioStore((s) => s.liveSessionId);
  const liveCaptureActive = useStudioStore((s) => s.liveCaptureActive);
  const liveTrackingState = useStudioStore((s) => s.liveTrackingState);
  const liveMetrics = useStudioStore((s) => s.liveMetrics);
  const liveError = useStudioStore((s) => s.liveError);

  const showSkeleton = useStudioStore((s) => s.showSkeleton);
  const showJoints = useStudioStore((s) => s.showJoints);
  const mirrorDisplay = useStudioStore((s) => s.mirrorDisplay);
  const confidenceThreshold = useStudioStore((s) => s.confidenceThreshold);
  const fullscreenTarget = useStudioStore((s) => s.fullscreenTarget);
  const browserWebcamEnabled = useStudioStore((s) => s.browserWebcamEnabled);
  const browserWebcamError = useStudioStore((s) => s.browserWebcamError);

  const setTrackingControl = useStudioStore((s) => s.setTrackingControl);
  const setFullscreenTarget = useStudioStore((s) => s.setFullscreenTarget);
  const setBrowserWebcamEnabled = useStudioStore((s) => s.setBrowserWebcamEnabled);
  const setBrowserWebcamError = useStudioStore((s) => s.setBrowserWebcamError);
  const checkBackendHealth = useStudioStore((s) => s.checkBackendHealth);
  const startLiveCapture = useStudioStore((s) => s.startLiveCapture);
  const stopLiveCapture = useStudioStore((s) => s.stopLiveCapture);

  const cameraSource = useSettingsStore((s) => s.cameraSource);
  const resolution = useSettingsStore((s) => s.resolution);
  const targetFps = useSettingsStore((s) => s.targetFps);
  const updateSetting = useSettingsStore((s) => s.updateSetting);

  const previewSequenceId = usePlaybackStore((s) => s.previewSequenceId);
  const setPreviewSequence = usePlaybackStore((s) => s.setPreviewSequence);
  const fps = usePlaybackStore((s) => s.fps);
  const isPlaying = usePlaybackStore((s) => s.isPlaying);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [mjpegError, setMjpegError] = useState(false);

  useEffect(() => {
    setMjpegError(false);
  }, [liveSessionId]);

  // Manage optional browser webcam stream ONLY when explicitly enabled in Preview mode
  useEffect(() => {
    let active = true;
    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    if (mode !== 'preview' || !browserWebcamEnabled) {
      stopStream();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setBrowserWebcamError('Browser MediaDevices API unavailable in this context.');
      setBrowserWebcamEnabled(false);
      return;
    }

    const [wStr, hStr] = resolution.split('x');
    navigator.mediaDevices
      .getUserMedia({
        video: {
          width: { ideal: Number(wStr) || 1280 },
          height: { ideal: Number(hStr) || 720 },
          frameRate: { ideal: targetFps },
        },
        audio: false,
      })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setBrowserWebcamError(null);
      })
      .catch((err) => {
        if (!active) return;
        setBrowserWebcamError(err instanceof Error ? err.message : 'Camera permission denied.');
        setBrowserWebcamEnabled(false);
      });

    return () => {
      active = false;
      stopStream();
    };
  }, [mode, browserWebcamEnabled, resolution, targetFps, setBrowserWebcamEnabled, setBrowserWebcamError]);

  // Draw 2D skeleton overlay on canvas in Preview mode
  useEffect(() => {
    if (mode !== 'preview') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle viewfinder grid when browser webcam is off
    if (!browserWebcamEnabled) {
      ctx.fillStyle = '#141416';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    if (!frame) return;

    const toPx = (img: [number, number, number]) => {
      const nx = mirrorDisplay ? 1 - img[0] : img[0];
      return { x: nx * w, y: img[1] * h };
    };

    if (showSkeleton) {
      const byId = indexLandmarks(frame.landmarks);
      ctx.lineWidth = 2.5;
      for (const [aId, bId] of SKELETON_CONNECTIONS) {
        const a = byId.get(aId);
        const b = byId.get(bId);
        if (!a?.valid || !b?.valid || !a.image || !b.image) continue;
        const pa = toPx(a.image);
        const pb = toPx(b.image);
        const minC = Math.min(a.confidence, b.confidence);
        ctx.strokeStyle = minC < confidenceThreshold ? '#F59E0B' : '#B9F568';
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }
    }

    if (showJoints) {
      for (const lm of frame.landmarks) {
        if (!lm.valid || !lm.image) continue;
        const p = toPx(lm.image);
        const r = lm.id <= 10 ? 2.5 : 4.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = lm.confidence < confidenceThreshold ? '#F59E0B' : '#FF642E';
        ctx.fill();
      }
    }
  }, [mode, frame, showSkeleton, showJoints, mirrorDisplay, confidenceThreshold, browserWebcamEnabled]);

  const isFullscreen = fullscreenTarget === 'camera';
  const [resW, resH] = resolution.split('x').map(Number);

  const handleStartLive = () => {
    const matched = availableDevices.find((d) => d.id === cameraSource);
    const devId = matched?.id ?? availableDevices[0]?.id ?? cameraSource ?? '0';
    void startLiveCapture(devId, resW || 1280, resH || 720, targetFps);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)]">
      {/* Viewport Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-3 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="h-3.5 w-3.5 shrink-0 text-[var(--mf-text-muted)]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)] whitespace-nowrap">
            Camera Feed
          </span>
          <span className="text-[11px] text-[var(--mf-text-subtle)] whitespace-nowrap">
            · {mode === 'live' ? 'Live AI Stream' : 'Preview Mode'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === 'preview' ? (
            <Select
              value={previewSequenceId}
              onValueChange={(v) => setPreviewSequence(v as typeof previewSequenceId)}
            >
              <SelectTrigger className="h-7 w-36 text-[11px]" aria-label="Demo sequence">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PREVIEW_SEQUENCES.map((seq) => (
                  <SelectItem key={seq.id} value={seq.id}>
                    Demo: {seq.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Select value={cameraSource} onValueChange={(v) => updateSetting('cameraSource', v)}>
              <SelectTrigger
                className="h-7 w-36 text-[11px]"
                aria-label="Camera device"
                disabled={!liveCaptureAvailable || liveCaptureActive}
              >
                <SelectValue placeholder="Select camera" />
              </SelectTrigger>
              <SelectContent>
                {availableDevices.length > 0 ? (
                  availableDevices.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.label}
                    </SelectItem>
                  ))
                ) : (
                  <SelectItem value="default-0">Camera 0 (Backend)</SelectItem>
                )}
              </SelectContent>
            </Select>
          )}

          <Select
            value={resolution}
            onValueChange={(v) => updateSetting('resolution', v as typeof resolution)}
            disabled={mode === 'live' && (!liveCaptureAvailable || liveCaptureActive)}
          >
            <SelectTrigger className="h-7 w-24 text-[11px]" aria-label="Resolution">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="640x480">480p</SelectItem>
              <SelectItem value="1280x720">720p</SelectItem>
              <SelectItem value="1920x1080">1080p</SelectItem>
            </SelectContent>
          </Select>

          <Tooltip content={showSkeleton ? 'Hide 2D skeleton overlay' : 'Show 2D skeleton overlay'}>
            <Button
              size="icon-sm"
              variant={showSkeleton ? 'primary' : 'secondary'}
              onClick={() => setTrackingControl('showSkeleton', !showSkeleton)}
              aria-label="Toggle skeleton overlay"
            >
              {showSkeleton ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </Button>
          </Tooltip>

          <Tooltip content={mirrorDisplay ? 'Disable mirror view' : 'Enable mirror view'}>
            <Button
              size="icon-sm"
              variant={mirrorDisplay ? 'primary' : 'secondary'}
              onClick={() => setTrackingControl('mirrorDisplay', !mirrorDisplay)}
              aria-label="Toggle mirror mode"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <Tooltip content={isFullscreen ? 'Exit fullscreen' : 'Fullscreen camera viewport'}>
            <Button
              size="icon-sm"
              variant="secondary"
              onClick={() => setFullscreenTarget(isFullscreen ? 'none' : 'camera')}
              aria-label="Toggle camera fullscreen"
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Viewport Body */}
      <div className="relative flex-1 bg-[#141416] overflow-hidden min-h-[240px]">
        {mode === 'preview' ? (
          <>
            {browserWebcamEnabled && (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 h-full w-full object-cover ${mirrorDisplay ? '-scale-x-100' : ''}`}
              />
            )}
            <canvas
              ref={canvasRef}
              width={640}
              height={480}
              className="relative z-10 h-full w-full object-contain"
            />
            <div className="absolute left-3 top-3 z-20 flex flex-col gap-1">
              <div className="rounded bg-[#181818]/85 px-2.5 py-1 text-[11px] text-[#F5F4F0] border border-[#383838]">
                <span className="font-medium text-[#B9F568]">Demo Pose Projection</span>
                <span className="mx-1.5 text-[#7E7C76]">·</span>
                <span className="font-mono-tabular">{isPlaying ? `${fps} FPS (Demo)` : 'Paused'}</span>
              </div>
              {browserWebcamEnabled && (
                <div className="rounded bg-[#181818]/85 px-2.5 py-1 text-[11px] text-[#F5F4F0] border border-[#FF642E]/60">
                  Browser Camera Preview Only — No AI Tracking Active
                </div>
              )}
              {browserWebcamError && (
                <div className="rounded bg-[#3B1715]/95 px-2.5 py-1 text-[11px] text-[#FCA5A5] border border-[#D93829]">
                  {browserWebcamError}
                </div>
              )}
            </div>

            <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2">
              <Button
                size="sm"
                variant={browserWebcamEnabled ? 'danger' : 'secondary'}
                onClick={() => setBrowserWebcamEnabled(!browserWebcamEnabled)}
              >
                {browserWebcamEnabled ? (
                  <>
                    <VideoOff className="h-3.5 w-3.5" />
                    Stop Camera Preview
                  </>
                ) : (
                  <>
                    <Camera className="h-3.5 w-3.5" />
                    Enable Camera Preview
                  </>
                )}
              </Button>
            </div>
          </>
        ) : backendStatus !== 'connected' ? (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <VideoOff className="h-8 w-8 text-[var(--mf-text-subtle)] mb-3" />
            <p className="font-display text-sm font-semibold text-[#F5F4F0]">
              Python Backend Disconnected
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#9E9D98]">
              {backendError ||
                'Live AI capture requires the local Python FastAPI engine. Preview fixtures are never substituted in Live AI mode.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => void checkBackendHealth()}>
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Connection
              </Button>
            </div>
          </div>
        ) : liveCaptureActive && liveSessionId ? (
          <>
            {!mjpegError ? (
              <img
                src={apiClient.getCapturePreviewUrl(liveSessionId)}
                alt="Live Python backend MJPEG stream"
                onError={() => setMjpegError(true)}
                className={`h-full w-full object-contain ${mirrorDisplay ? '-scale-x-100' : ''}`}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                <p className="text-xs font-medium text-[#F5F4F0]">MJPEG Preview Stream Unavailable</p>
                <p className="mt-1 text-[11px] text-[#9E9D98]">
                  Session {liveSessionId} is active; waiting for video stream frames.
                </p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => setMjpegError(false)}>
                  Reconnect Stream
                </Button>
              </div>
            )}
            <div className="absolute left-3 top-3 z-20 flex items-center gap-2 rounded bg-[#181818]/90 px-2.5 py-1 text-[11px] text-[#F5F4F0] border border-[#383838]">
              <span
                className={`font-medium ${
                  liveTrackingState === 'tracked'
                    ? 'text-[#B9F568]'
                    : liveTrackingState === 'no_person' || liveTrackingState === 'low_confidence'
                      ? 'text-[#F59E0B]'
                      : 'text-[#FF642E]'
                }`}
              >
                {liveTrackingState.replace('_', ' ')}
              </span>
              <span className="text-[#7E7C76]">·</span>
              <span className="font-mono-tabular">
                {liveMetrics ? `${liveMetrics.inference_fps.toFixed(1)} FPS` : 'Measuring FPS...'}
              </span>
            </div>
            <div className="absolute bottom-3 left-3 z-20">
              <Button size="sm" variant="danger" onClick={() => void stopLiveCapture()}>
                <Square className="h-3.5 w-3.5" />
                Stop Capture
              </Button>
            </div>
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <Camera className="h-8 w-8 text-[#B9F568] mb-3" />
            <p className="font-display text-sm font-semibold text-[#F5F4F0]">
              {liveCaptureAvailable ? 'Backend Connected — Ready for Capture' : 'Live Capture Unavailable'}
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#9E9D98]">
              {liveCaptureAvailable
                ? 'Select a camera source and resolution above, then start capture to stream real-time pose packets.'
                : 'The connected backend does not provide live camera and pose streaming.'}
            </p>
            {liveError && (
              <p className="mt-2 text-xs text-[#FCA5A5]">{liveError}</p>
            )}
            <Button variant="primary" size="md" className="mt-4" disabled={!liveCaptureAvailable} onClick={handleStartLive}>
              <Play className="h-3.5 w-3.5" />
              Start Live Capture
            </Button>
          </div>
        )}
      </div>

      {/* Footer Status Bar */}
      <div className="flex items-center justify-between border-t border-[var(--mf-border)] bg-[var(--mf-surface)] px-3 py-1.5 text-[11px] text-[var(--mf-text-muted)]">
        <div className="flex items-center gap-3">
          <span>
            Status:{' '}
            <strong className="font-medium text-[var(--mf-text)]">
              {mode === 'preview'
                ? 'Demo Sequence Active'
                : backendStatus !== 'connected'
                  ? 'Backend Offline'
                  : liveCaptureActive
                    ? liveTrackingState
                    : liveCaptureAvailable ? 'Standby' : 'Unavailable'}
            </strong>
          </span>
          <span className="text-[var(--mf-text-subtle)]">·</span>
          <span className="font-mono-tabular">{resolution}</span>
        </div>
        <div className="font-mono-tabular">
          {mode === 'preview'
            ? `${fps} FPS (Demo)`
            : liveMetrics
              ? `${liveMetrics.capture_fps.toFixed(1)} cap / ${liveMetrics.inference_fps.toFixed(1)} inf FPS`
              : '-- FPS'}
        </div>
      </div>
    </div>
  );
};
