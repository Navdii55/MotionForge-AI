import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Film,
  FolderOpen,
  Play,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiClient } from '@/src/services/apiClient';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { canCaptureLive, hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';
import { ArticulatedAvatar } from '@/src/three/ArticulatedAvatar';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import { Button } from '@/src/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/src/components/ui/dialog';

export const WorkspacePage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const liveSnapshot = useStudioStore((s) => s.liveSnapshot);
  const liveSession = useStudioStore((s) => s.liveSessionId);
  const liveHealth = useStudioStore((s) => s.liveHealth);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const liveCaptureAvailable = useStudioStore(canCaptureLive);
  const videoUploadAvailable = useStudioStore((s) => hasLiveCapability(s, 'video_upload'));
  const availableDevices = useStudioStore((s) => s.availableDevices);
  const selectedAvatarId = useStudioStore((s) => s.selectedAvatarId);
  const motionSmoothing = useStudioStore((s) => s.motionSmoothing);
  const setPage = useStudioStore((s) => s.setPage);
  const checkBackendHealth = useStudioStore((s) => s.checkBackendHealth);

  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const liveRecordings = useLibraryStore((s) => s.liveRecordings);
  const loadedLiveMotions = useLibraryStore((s) => s.loadedLiveMotions);
  const fetchLiveRecordingMotion = useLibraryStore((s) => s.fetchLiveRecordingMotion);

  const currentFrameIndex = usePlaybackStore((s) => s.currentFrameIndex);
  const loadRecordingFrames = usePlaybackStore((s) => s.loadRecordingFrames);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeList = useMemo(() => {
    if (mode === 'live') {
      return liveRecordings.map((r) => ({
        id: r.id,
        name: r.name,
        source: 'live' as const,
        duration_ms: r.duration_ms,
        frame_count: r.frame_count,
        created_at: r.created_at,
      }));
    }
    return previewRecordings.map((r) => ({
      id: r.id,
      name: r.name,
      source: r.source,
      duration_ms: r.duration_ms,
      frame_count: r.frame_count,
      created_at: r.created_at,
    }));
  }, [mode, liveRecordings, previewRecordings]);

  const effectiveSelectedId =
    selectedId && activeList.some((item) => item.id === selectedId)
      ? selectedId
      : activeList[0]?.id ?? null;

  useEffect(() => {
    if (mode === 'live' && backendStatus === 'connected' && effectiveSelectedId && !loadedLiveMotions[effectiveSelectedId]) {
      const meta = liveRecordings.find((r) => r.id === effectiveSelectedId);
      if (meta) {
        void fetchLiveRecordingMotion(meta);
      }
    }
  }, [mode, backendStatus, effectiveSelectedId, loadedLiveMotions, liveRecordings, fetchLiveRecordingMotion]);

  const selectedSession = useMemo(() => {
    if (!effectiveSelectedId) return null;
    if (mode === 'preview') {
      return previewRecordings.find((r) => r.id === effectiveSelectedId) ?? null;
    }
    return loadedLiveMotions[effectiveSelectedId] ?? null;
  }, [mode, effectiveSelectedId, previewRecordings, loadedLiveMotions]);

  const previewFrame = useMemo(() => {
    if (!selectedSession || selectedSession.frames.length === 0) return null;
    const idx = Math.floor(currentFrameIndex) % selectedSession.frames.length;
    return selectedSession.frames[idx] ?? selectedSession.frames[0];
  }, [selectedSession, currentFrameIndex]);

  const handleContinueEditing = async (id: string) => {
    if (mode === 'preview') {
      const rec = previewRecordings.find((r) => r.id === id);
      if (rec) {
        loadRecordingFrames(
          rec.id,
          rec.frames.length,
          rec.fps,
          Math.round((rec.trim_start_ms / 1000) * rec.fps),
          Math.round((rec.trim_end_ms / 1000) * rec.fps),
          rec.smoothing_applied
        );
        setPage('animation-editor');
      }
    } else {
      const meta = liveRecordings.find((r) => r.id === id);
      if (!meta) return;
      const loaded = await fetchLiveRecordingMotion(meta);
      if (loaded) {
        loadRecordingFrames(loaded.id, loaded.frames.length, loaded.fps);
        setPage('animation-editor');
      }
    }
  };

  const handleVideoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (mode !== 'live' || !videoUploadAvailable) {
      setUploadStatus(
        'Video pose inference requires Live AI mode with the Python FastAPI + MediaPipe backend connected.'
      );
      setImportDialogOpen(true);
      return;
    }

    try {
      setUploadStatus(`Uploading ${file.name} to Python inference worker...`);
      setImportDialogOpen(true);
      const res = await apiClient.processVideo(file);
      setUploadStatus(`Processing job queued (${res.job_id}). Check Motion Library upon completion.`);
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'Failed to enqueue video processing job.');
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {/* Top Quick Actions & Availability Indicators */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="md" onClick={() => setPage('live-capture')}>
            <Camera className="h-3.5 w-3.5" />
            New Capture
          </Button>
          <Button variant="secondary" size="md" disabled={mode === 'live' && !videoUploadAvailable} onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            Import Video
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => void handleVideoFileSelected(e)}
          />
          <Button variant="secondary" size="md" onClick={() => setPage('library')}>
            <FolderOpen className="h-3.5 w-3.5" />
            Open Recording
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--mf-text-muted)]">
          <div className="flex items-center gap-1.5">
            {backendStatus === 'connected' ? (
              <Wifi className="h-3.5 w-3.5 text-[#4D8B16] dark:text-[#B9F568]" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[var(--mf-text-subtle)]" />
            )}
            <span>
              Backend:{' '}
              <strong className="font-medium text-[var(--mf-text)]">
                {backendStatus === 'connected' ? 'Online' : 'Offline'}
              </strong>
            </span>
            {backendStatus !== 'connected' && mode === 'live' && (
              <button
                type="button"
                onClick={() => void checkBackendHealth()}
                className="text-[#FF642E] hover:underline cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>

          <span className="text-[var(--mf-border-strong)]" aria-hidden="true">
            ·
          </span>

          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mf-text-muted)]" />
            <span>
              Cameras:{' '}
              <strong className="font-medium text-[var(--mf-text)]">
                {mode === 'live'
                  ? liveCaptureAvailable
                    ? `${availableDevices.length} configured`
                    : 'Unavailable'
                  : 'Preview Mode'}
              </strong>
            </span>
          </div>
          {mode === 'live' && <div>
            {liveSession ? `Capture ${liveSnapshot?.state ?? 'STARTING'} · ${liveSession.slice(0, 8)}` : liveSnapshot?.state ?? 'Idle'}
            {liveHealth?.engine && ` · ${liveHealth.engine.streaming_ready ? 'Stream ready' : 'Stream unavailable'}`}
            {liveHealth?.capabilities.pose_landmarker && ' · Body'}
            {liveHealth?.capabilities.hand_landmarker && ' · Hands'}
            {liveHealth?.capabilities.stabilized_skeleton && ' · Stabilization'}
          </div>}
        </div>
      </div>

      {/* Main Split: Recent Sessions & Interactive 3D Preview */}
      <div className="grid flex-1 min-h-[420px] grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Recent Sessions List */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
            <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              {mode === 'live' ? 'Live Capture Sessions (SQLite)' : 'Recent Demo Animations (Preview)'}
            </h2>
            <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
              {activeList.length} items
            </span>
          </div>

          {activeList.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <Film className="h-7 w-7 text-[var(--mf-text-subtle)] mb-2" />
              <p className="font-display text-xs font-semibold text-[var(--mf-text)]">
                No {mode === 'live' ? 'live recordings' : 'saved preview animations'} found
              </p>
              <p className="mt-1 max-w-xs text-[11px] text-[var(--mf-text-muted)]">
                {mode === 'live'
                  ? 'Live recording and library storage are unavailable.'
                  : 'Record a capture session or restore demonstration sequences in Settings.'}
              </p>
              <Button variant="primary" size="sm" className="mt-3" onClick={() => setPage('live-capture')}>
                Go to Live Capture
              </Button>
            </div>
          ) : (
            <div className="flex-1 divide-y divide-[var(--mf-border)] overflow-y-auto">
              {activeList.map((item) => {
                const isSelected = item.id === effectiveSelectedId;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#FF642E]/10' : 'hover:bg-[var(--mf-surface)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--mf-text)]">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                        <span>{(item.duration_ms / 1000).toFixed(2)}s</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.frame_count} frames</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.source === 'preview' ? 'Demo' : 'Live'}</span>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant={isSelected ? 'primary' : 'secondary'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleContinueEditing(item.id);
                      }}
                    >
                      <Play className="h-3 w-3" />
                      Edit
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Interactive 3D Preview Viewport */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-xs font-semibold text-[var(--mf-text)] truncate">
                {selectedSession ? selectedSession.name : '3D Rig Preview'}
              </span>
              {selectedSession && (
                <span className="text-[11px] text-[var(--mf-text-subtle)] whitespace-nowrap">
                  · {selectedSession.source === 'preview' ? 'Demonstration Fixture' : 'Live SQLite Capture'}
                </span>
              )}
            </div>
            {effectiveSelectedId && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleContinueEditing(effectiveSelectedId)}
              >
                Continue Editing
              </Button>
            )}
          </div>

          <div className="relative flex-1 min-h-[300px]">
            <StudioCanvas drivePlayback={Boolean(selectedSession)}>
              <ArticulatedAvatar
                frame={previewFrame}
                avatarId={selectedAvatarId}
                smoothing={motionSmoothing}
              />
            </StudioCanvas>
            <div className="pointer-events-none absolute bottom-3 left-3 rounded bg-[#181818]/80 px-2.5 py-1 text-[11px] text-[#F5F4F0] border border-[#3A3A3A]">
              Orbit: Left Drag · Pan: Right Drag · Zoom: Scroll
            </div>
          </div>
        </div>
      </div>

      {/* Video Import Feedback Dialog */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Video Motion Extraction</DialogTitle>
            <DialogDescription>{uploadStatus}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="primary" onClick={() => setImportDialogOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
