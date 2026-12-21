import React, { useEffect, useRef, useState } from 'react';
import {
  Bone,
  Box,
  ChevronDown,
  ChevronUp,
  Circle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Save,
  Square,
} from 'lucide-react';
import type { CameraPreset } from '@/src/types/studio';
import { useActiveFrame } from '@/src/hooks/useActiveFrame';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';
import { ArticulatedAvatar } from '@/src/three/ArticulatedAvatar';
import { SkeletonVisualizer } from '@/src/three/SkeletonVisualizer';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import { CameraFeedViewport } from '@/src/studio/CameraFeedViewport';
import { TimelinePanel } from '@/src/studio/TimelinePanel';
import { TrackingControlPanel } from '@/src/studio/TrackingControlPanel';
import { LiveSkeleton } from '@/src/three/LiveSkeleton';
import { Button } from '@/src/components/ui/button';
import { Tooltip } from '@/src/components/ui/tooltip';

export const LiveCapturePage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const liveView = useStudioStore((s) => s.poseFilterView);
  const recordingsAvailable = useStudioStore((s) => hasLiveCapability(s, 'recordings'));
  const liveCaptureActive = useStudioStore((s) => s.liveCaptureActive);
  const liveRecordingActive = useStudioStore((s) => s.liveRecordingActive);
  const liveRecordingStartMs = useStudioStore((s) => s.liveRecordingStartMs);
  const liveTrackingState = useStudioStore((s) => s.liveTrackingState);
  const previewRecordingActive = useStudioStore((s) => s.previewRecordingActive);
  const previewRecordingStartMs = useStudioStore((s) => s.previewRecordingStartMs);
  const previewCapturedFrames = useStudioStore((s) => s.previewCapturedFrames);

  const selectedAvatarId = useStudioStore((s) => s.selectedAvatarId);
  const showJoints = useStudioStore((s) => s.showJoints);
  const showSkeleton = useStudioStore((s) => s.showSkeleton);
  const showFloorGrid = useStudioStore((s) => s.showFloorGrid);
  const wireframe = useStudioStore((s) => s.wireframe);
  const handTracking = useStudioStore((s) => s.handTracking);
  const faceTracking = useStudioStore((s) => s.faceTracking);
  const motionSmoothing = useStudioStore((s) => s.motionSmoothing);
  const confidenceThreshold = useStudioStore((s) => s.confidenceThreshold);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);
  const timelineExpanded = useStudioStore((s) => s.timelineExpanded);
  const fullscreenTarget = useStudioStore((s) => s.fullscreenTarget);

  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);
  const triggerCameraReset = useStudioStore((s) => s.triggerCameraReset);
  const setTrackingControl = useStudioStore((s) => s.setTrackingControl);
  const setTimelineExpanded = useStudioStore((s) => s.setTimelineExpanded);
  const setFullscreenTarget = useStudioStore((s) => s.setFullscreenTarget);
  const startLiveRecording = useStudioStore((s) => s.startLiveRecording);
  const stopLiveRecording = useStudioStore((s) => s.stopLiveRecording);
  const startPreviewRecording = useStudioStore((s) => s.startPreviewRecording);
  const appendPreviewCapturedFrame = useStudioStore((s) => s.appendPreviewCapturedFrame);
  const stopPreviewRecording = useStudioStore((s) => s.stopPreviewRecording);
  const clearPreviewCapturedFrames = useStudioStore((s) => s.clearPreviewCapturedFrames);
  const resetSessionState = useStudioStore((s) => s.resetSessionState);

  const previewSequenceId = usePlaybackStore((s) => s.previewSequenceId);
  const fps = usePlaybackStore((s) => s.fps);
  const currentFrameIndex = usePlaybackStore((s) => s.currentFrameIndex);
  const savePreviewRecording = useLibraryStore((s) => s.savePreviewRecording);
  const storageError = useLibraryStore((s) => s.storageError);

  const { frame, sourceLabel } = useActiveFrame();

  const [splitRatio, setSplitRatio] = useState(46);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const lastRecordedFrameIdxRef = useRef<number>(-1);

  const isRecording = mode === 'live' ? liveRecordingActive : previewRecordingActive;
  const recordStartMs = mode === 'live' ? liveRecordingStartMs : previewRecordingStartMs;

  useEffect(() => {
    if (!isRecording || !recordStartMs) {
      setElapsedMs(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - recordStartMs);
    }, 100);
    return () => window.clearInterval(id);
  }, [isRecording, recordStartMs]);

  // Capture exact Preview frames played during the recording interval
  useEffect(() => {
    if (mode !== 'preview' || !previewRecordingActive || !frame) {
      lastRecordedFrameIdxRef.current = -1;
      return;
    }
    const roundedIdx = Math.floor(currentFrameIndex);
    if (roundedIdx !== lastRecordedFrameIdxRef.current) {
      lastRecordedFrameIdxRef.current = roundedIdx;
      appendPreviewCapturedFrame(frame);
    }
  }, [mode, previewRecordingActive, currentFrameIndex, frame, appendPreviewCapturedFrame]);

  const formatTimer = (ms: number) => {
    const secs = Math.floor(ms / 1000);
    const mins = Math.floor(secs / 60);
    const remSec = secs % 60;
    const tenths = Math.floor((ms % 1000) / 100);
    return `${String(mins).padStart(2, '0')}:${String(remSec).padStart(2, '0')}.${tenths}`;
  };

  const handleStartRecord = async () => {
    setSaveFeedback(null);
    if (mode === 'live') {
      await startLiveRecording();
    } else {
      lastRecordedFrameIdxRef.current = -1;
      startPreviewRecording();
    }
  };

  const handleStopRecord = async () => {
    if (mode === 'live') {
      const savedId = await stopLiveRecording();
      if (savedId) {
        setSaveFeedback({ text: 'Live recording committed to backend SQLite.' });
        window.setTimeout(() => setSaveFeedback(null), 3500);
      }
    } else {
      stopPreviewRecording();
    }
  };

  const handleSavePreviewRecording = async () => {
    if (mode === 'live') {
      if (liveRecordingActive) {
        await handleStopRecord();
      }
      return;
    }

    if (previewRecordingActive) {
      stopPreviewRecording();
    }

    const captured = useStudioStore.getState().previewCapturedFrames;
    if (captured.length === 0) {
      setSaveFeedback({
        text: 'Record an interval first with Start / Stop Recording before saving.',
        isError: true,
      });
      window.setTimeout(() => setSaveFeedback(null), 3500);
      return;
    }

    const durationMs = captured[captured.length - 1]?.t_ms ?? 0;
    const id = `demo_rec_${Date.now()}`;
    const ok = await savePreviewRecording({
      id,
      name: `Demo Capture (${previewSequenceId}) · ${captured.length}f`,
      source: 'preview',
      sequenceId: previewSequenceId,
      duration_ms: durationMs,
      frame_count: captured.length,
      fps,
      created_at: new Date().toISOString(),
      trim_start_ms: 0,
      trim_end_ms: durationMs,
      smoothing_applied: motionSmoothing,
      frames: captured,
      has_hands: handTracking,
      has_face: faceTracking,
      notes: `Recorded interval (${captured.length} frames) in Preview Mode`,
    });

    if (ok) {
      clearPreviewCapturedFrames();
      setSaveFeedback({
        text: `Saved ${captured.length} captured frames (${(durationMs / 1000).toFixed(2)}s) to Motion Library.`,
      });
    } else {
      setSaveFeedback({
        text: useLibraryStore.getState().storageError || 'Failed to persist recording in IndexedDB.',
        isError: true,
      });
    }
    window.setTimeout(() => setSaveFeedback(null), 4000);
  };

  const handleDividerDrag = (e: React.PointerEvent) => {
    const container = (e.currentTarget.parentElement as HTMLElement) || null;
    if (!container) return;
    e.preventDefault();
    const onMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.max(25, Math.min(72, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const avatarFullscreen = fullscreenTarget === 'avatar';
  const cameraFullscreen = fullscreenTarget === 'camera';
  const presets: Array<{ id: CameraPreset; label: string }> = [
    { id: 'perspective', label: 'Persp' },
    { id: 'front', label: 'Front' },
    { id: 'side', label: 'Side' },
    { id: 'rear', label: 'Rear' },
  ];

  const liveRecordDisabled = mode === 'live' && (!recordingsAvailable || !liveCaptureActive);
  const saveDisabled =
    mode === 'live'
      ? !liveRecordingActive
      : !previewRecordingActive && previewCapturedFrames.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Main Studio Workspace Row */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Dual Viewports Container */}
        <div className="flex flex-1 min-w-0 min-h-0 flex-col p-2.5 gap-2 overflow-hidden">
          <div className="flex flex-1 min-h-0 flex-col lg:flex-row gap-2 lg:gap-0">
            {/* Left Viewport: Camera Feed */}
            {!avatarFullscreen && (
              <div
                style={{ width: cameraFullscreen ? '100%' : undefined, flexBasis: cameraFullscreen ? '100%' : `${splitRatio}%` }}
                className="min-h-[220px] lg:min-h-0 lg:shrink-0 overflow-hidden"
              >
                <CameraFeedViewport frame={frame} />
              </div>
            )}

            {/* Resizable Divider */}
            {!avatarFullscreen && !cameraFullscreen && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize camera and 3D viewports"
                onPointerDown={handleDividerDrag}
                className="hidden lg:flex w-2.5 shrink-0 cursor-col-resize items-center justify-center group"
              >
                <div className="h-10 w-1 rounded-full bg-[var(--mf-border)] group-hover:bg-[#FF642E] transition-colors" />
              </div>
            )}

            {/* Right Viewport: Animated 3D Avatar */}
            {!cameraFullscreen && (
              <div className="flex flex-1 min-w-0 min-h-[260px] lg:min-h-0 flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-3 py-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Box className="h-3.5 w-3.5 shrink-0 text-[#FF642E]" />
                    <span className="font-display text-xs font-semibold text-[var(--mf-text)] whitespace-nowrap">
                      {mode === 'live' ? 'Live 3D Skeleton' : '3D Avatar Viewport'}
                    </span>
                    <span className="text-[11px] text-[var(--mf-text-subtle)] whitespace-nowrap">
                      · {sourceLabel}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setCameraPreset(p.id)}
                        className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          cameraPreset === p.id
                            ? 'bg-[#FF642E] text-white'
                            : 'text-[var(--mf-text-muted)] hover:bg-[var(--mf-surface-elevated)] hover:text-[var(--mf-text)]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}

                    <Tooltip content="Reset camera">
                      <Button size="icon-sm" variant="secondary" onClick={triggerCameraReset} aria-label="Reset camera">
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={showJoints ? 'Hide 3D skeleton overlay' : 'Show 3D skeleton overlay'}>
                      <Button
                        size="icon-sm"
                        variant={showJoints ? 'primary' : 'secondary'}
                        onClick={() => setTrackingControl('showJoints', !showJoints)}
                        aria-label="Toggle 3D skeleton overlay"
                      >
                        <Bone className="h-3.5 w-3.5" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={wireframe ? 'Disable wireframe' : 'Enable wireframe'}>
                      <Button
                        size="icon-sm"
                        variant={wireframe ? 'primary' : 'secondary'}
                        onClick={() => setTrackingControl('wireframe', !wireframe)}
                        aria-label="Toggle wireframe mode"
                      >
                        <Box className="h-3.5 w-3.5" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={avatarFullscreen ? 'Exit fullscreen' : 'Fullscreen 3D viewport'}>
                      <Button
                        size="icon-sm"
                        variant="secondary"
                        onClick={() => setFullscreenTarget(avatarFullscreen ? 'none' : 'avatar')}
                        aria-label="Toggle 3D viewport fullscreen"
                      >
                        {avatarFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                      </Button>
                    </Tooltip>
                  </div>
                </div>

                <div className="relative flex-1 min-h-0">
                  <StudioCanvas
                    cameraPreset={cameraPreset}
                    cameraResetNonce={cameraResetNonce}
                    showFloorGrid={showFloorGrid}
                    drivePlayback={mode === 'preview'}
                    liveSkeleton={mode === 'live'}
                  >
                    {mode === 'live' ? <LiveSkeleton view={liveView} /> : <>
                    <ArticulatedAvatar
                      frame={frame}
                      avatarId={selectedAvatarId}
                      wireframe={wireframe}
                      showHands={handTracking}
                      showFace={faceTracking}
                      smoothing={motionSmoothing}
                      showSkeletonOverlay={showSkeleton}
                    />
                    {showJoints && frame && (
                      <SkeletonVisualizer
                        landmarks={frame.landmarks}
                        showBones={showSkeleton}
                        showJoints={showJoints}
                        confidenceThreshold={confidenceThreshold}
                        opacity={0.78}
                      />
                    )}
                    </>}
                  </StudioCanvas>

                  {frame && (
                    <div className="pointer-events-none absolute bottom-2.5 right-3 rounded bg-[#181818]/80 px-2.5 py-1 font-mono-tabular text-[11px] text-[#F5F4F0] border border-[#383838]">
                      Conf: {(frame.metrics.confidence_avg * 100).toFixed(0)}% · L-Elbow:{' '}
                      {frame.joint_angles_deg.left_elbow == null ? '—' : `${frame.joint_angles_deg.left_elbow}°`} · R-Knee:{' '}
                      {frame.joint_angles_deg.right_knee == null ? '—' : `${frame.joint_angles_deg.right_knee}°`}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Right Tracking Controls */}
        <TrackingControlPanel currentFrame={frame} />
      </div>

      {/* Expandable Bottom Timeline (Preview only or Live recording review) */}
      {timelineExpanded && mode === 'preview' && (
        <TimelinePanel compact showTracks={false} sourceLabel={sourceLabel} />
      )}

      {/* Bottom Capture Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mf-border)] bg-[var(--mf-surface)] px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isRecording ? (
            <Button
              variant="primary"
              size="sm"
              disabled={liveRecordDisabled}
              onClick={() => void handleStartRecord()}
            >
              <Circle className="h-3 w-3 fill-current" />
              Start Recording
            </Button>
          ) : (
            <Button variant="danger" size="sm" onClick={() => void handleStopRecord()}>
              <Square className="h-3 w-3 fill-current" />
              Stop Recording
            </Button>
          )}

          <div className="flex items-center gap-2 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 py-1 font-mono-tabular text-xs">
            <span className={isRecording ? 'text-[#FF642E] font-semibold' : 'text-[var(--mf-text-muted)]'}>
              {formatTimer(elapsedMs)}
            </span>
            {mode === 'preview' && previewCapturedFrames.length > 0 && (
              <span className="text-[11px] text-[var(--mf-text-subtle)]">
                · {previewCapturedFrames.length}f
              </span>
            )}
          </div>

          <Button
            variant="secondary"
            size="sm"
            disabled={saveDisabled}
            onClick={() => void handleSavePreviewRecording()}
          >
            <Save className="h-3.5 w-3.5" />
            Save Recording
          </Button>

          <Button variant="ghost" size="sm" onClick={resetSessionState}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Session
          </Button>

          {(saveFeedback || storageError) && (
            <span
              className={`text-xs font-medium ${
                saveFeedback?.isError || (!saveFeedback && storageError)
                  ? 'text-[#D93829]'
                  : 'text-[#4D8B16] dark:text-[#B9F568]'
              }`}
            >
              {saveFeedback?.text ?? storageError}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--mf-text-muted)]">
            Capture:{' '}
            <strong className="font-medium text-[var(--mf-text)]">
              {isRecording
                ? 'Recording'
                : mode === 'live'
                  ? liveCaptureActive
                    ? liveTrackingState
                    : 'Idle'
                  : previewCapturedFrames.length > 0
                    ? `${previewCapturedFrames.length}f Captured`
                    : 'Preview Ready'}
            </strong>
          </span>

          {mode === 'preview' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setTimelineExpanded(!timelineExpanded)}
            >
              {timelineExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              Timeline
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
