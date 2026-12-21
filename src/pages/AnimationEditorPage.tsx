import React, { useState } from 'react';
import { Film, Redo2, RotateCcw, Save, Undo2 } from 'lucide-react';
import { PREVIEW_SEQUENCES, getPreviewSequenceFrames } from '@/src/data/previewMotions';
import { useActiveFrame } from '@/src/hooks/useActiveFrame';
import { apiClient } from '@/src/services/apiClient';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';
import { ArticulatedAvatar } from '@/src/three/ArticulatedAvatar';
import { SkeletonVisualizer } from '@/src/three/SkeletonVisualizer';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import { TimelinePanel } from '@/src/studio/TimelinePanel';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Slider } from '@/src/components/ui/slider';
import { Tooltip } from '@/src/components/ui/tooltip';

export const AnimationEditorPage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const recordingsAvailable = useStudioStore((s) => hasLiveCapability(s, 'recordings'));
  const selectedAvatarId = useStudioStore((s) => s.selectedAvatarId);
  const showJoints = useStudioStore((s) => s.showJoints);
  const showFloorGrid = useStudioStore((s) => s.showFloorGrid);
  const handTracking = useStudioStore((s) => s.handTracking);
  const faceTracking = useStudioStore((s) => s.faceTracking);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);

  const previewSequenceId = usePlaybackStore((s) => s.previewSequenceId);
  const activeRecordingId = usePlaybackStore((s) => s.activeRecordingId);
  const fps = usePlaybackStore((s) => s.fps);
  const trimStartFrame = usePlaybackStore((s) => s.trimStartFrame);
  const trimEndFrame = usePlaybackStore((s) => s.trimEndFrame);
  const editorSmoothing = usePlaybackStore((s) => s.editorSmoothing);
  const undoStack = usePlaybackStore((s) => s.undoStack);
  const redoStack = usePlaybackStore((s) => s.redoStack);

  const setPreviewSequence = usePlaybackStore((s) => s.setPreviewSequence);
  const loadRecordingFrames = usePlaybackStore((s) => s.loadRecordingFrames);
  const setEditorSmoothing = usePlaybackStore((s) => s.setEditorSmoothing);
  const resetEdits = usePlaybackStore((s) => s.resetEdits);
  const undo = usePlaybackStore((s) => s.undo);
  const redo = usePlaybackStore((s) => s.redo);

  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const liveRecordings = useLibraryStore((s) => s.liveRecordings);
  const loadedLiveMotions = useLibraryStore((s) => s.loadedLiveMotions);
  const storageError = useLibraryStore((s) => s.storageError);
  const savePreviewRecording = useLibraryStore((s) => s.savePreviewRecording);
  const fetchLiveRecordingMotion = useLibraryStore((s) => s.fetchLiveRecordingMotion);

  const { frame, sourceLabel } = useActiveFrame();
  const [saveNotice, setSaveNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const activePreviewRec =
    mode === 'preview' ? previewRecordings.find((r) => r.id === activeRecordingId) : undefined;
  const activeLiveRec =
    mode === 'live' && activeRecordingId ? loadedLiveMotions[activeRecordingId] : undefined;
  const hasLoadedClip = mode === 'preview' || Boolean(activeLiveRec);

  const showNotice = (text: string, isError = false) => {
    setSaveNotice({ text, isError });
    window.setTimeout(() => setSaveNotice(null), 3500);
  };

  const handleSaveAnimation = async () => {
    const trimStartMs = Math.round((trimStartFrame / Math.max(1, fps)) * 1000);
    const trimEndMs = Math.round((trimEndFrame / Math.max(1, fps)) * 1000);

    if (mode === 'live') {
      if (!activeRecordingId || !recordingsAvailable) {
        showNotice('Saving requires a backend with recording support and an open Live recording.', true);
        return;
      }
      try {
        await apiClient.saveRevision(activeRecordingId, {
          trim_start_ms: trimStartMs,
          trim_end_ms: trimEndMs,
          smoothing: editorSmoothing,
        });
        showNotice('Saved revision to Python backend.');
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to save revision.', true);
      }
      return;
    }

    if (activePreviewRec) {
      const ok = await savePreviewRecording({
        ...activePreviewRec,
        trim_start_ms: trimStartMs,
        trim_end_ms: trimEndMs,
        smoothing_applied: editorSmoothing,
      });
      if (ok) {
        showNotice('Updated recording trim & smoothing locally.');
      } else {
        showNotice(useLibraryStore.getState().storageError || 'Failed to update recording in IndexedDB.', true);
      }
    } else {
      const frames = getPreviewSequenceFrames(previewSequenceId);
      const id = `demo_edit_${Date.now()}`;
      const ok = await savePreviewRecording({
        id,
        name: `Edited Demo (${previewSequenceId})`,
        source: 'preview',
        sequenceId: previewSequenceId,
        duration_ms: frames[frames.length - 1]?.t_ms ?? 4000,
        frame_count: frames.length,
        fps: 30,
        created_at: new Date().toISOString(),
        trim_start_ms: trimStartMs,
        trim_end_ms: trimEndMs,
        smoothing_applied: editorSmoothing,
        frames,
        has_hands: true,
        has_face: true,
        notes: 'Saved from Animation Editor (Preview mode)',
      });
      if (ok) {
        loadRecordingFrames(id, frames.length, 30, trimStartFrame, trimEndFrame, editorSmoothing);
        showNotice('Saved new demo animation to Motion Library.');
      } else {
        showNotice(useLibraryStore.getState().storageError || 'Failed to save demo animation to IndexedDB.', true);
      }
    }
  };

  const selectValue =
    mode === 'live'
      ? activeRecordingId ?? ''
      : activeRecordingId
        ? `rec:${activeRecordingId}`
        : `seq:${previewSequenceId}`;

  const handleClipChange = async (val: string) => {
    if (mode === 'live') {
      const meta = liveRecordings.find((r) => r.id === val);
      if (!meta) return;
      const loaded = await fetchLiveRecordingMotion(meta);
      if (loaded) {
        loadRecordingFrames(
          loaded.id,
          loaded.frames.length,
          loaded.fps,
          Math.round((loaded.trim_start_ms / 1000) * loaded.fps),
          Math.round((loaded.trim_end_ms / 1000) * loaded.fps),
          loaded.smoothing_applied
        );
      } else {
        showNotice('Unable to load recording motion frames from backend.', true);
      }
      return;
    }

    if (val.startsWith('seq:')) {
      setPreviewSequence(val.slice(4) as typeof previewSequenceId);
    } else if (val.startsWith('rec:')) {
      const id = val.slice(4);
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
      }
    }
  };

  const headerTitle =
    mode === 'live'
      ? activeLiveRec?.name ?? 'No Live Recording Loaded'
      : activePreviewRec
        ? activePreviewRec.name
        : `Demo Sequence: ${previewSequenceId}`;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-3.5 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Film className="h-4 w-4 shrink-0 text-[#FF642E]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)] truncate">
            {headerTitle}
          </span>
          <span className="text-[11px] text-[var(--mf-text-muted)] whitespace-nowrap">
            · {sourceLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={selectValue}
            onValueChange={(val) => void handleClipChange(val)}
            disabled={mode === 'live' && liveRecordings.length === 0}
          >
            <SelectTrigger className="h-7 w-52 text-[11px]" aria-label="Select clip to edit">
              <SelectValue placeholder={mode === 'live' ? 'No live recordings' : undefined} />
            </SelectTrigger>
            <SelectContent>
              {mode === 'preview' ? (
                <>
                  {PREVIEW_SEQUENCES.map((seq) => (
                    <SelectItem key={`seq:${seq.id}`} value={`seq:${seq.id}`}>
                      Demo: {seq.label}
                    </SelectItem>
                  ))}
                  {previewRecordings.map((r) => (
                    <SelectItem key={`rec:${r.id}`} value={`rec:${r.id}`}>
                      Saved: {r.name}
                    </SelectItem>
                  ))}
                </>
              ) : (
                liveRecordings.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    Live: {r.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-2 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 py-1">
            <span className="text-[11px] text-[var(--mf-text-muted)] whitespace-nowrap">Smooth</span>
            <div className="w-20">
              <Slider
                min={0}
                max={1}
                step={0.05}
                value={[editorSmoothing]}
                disabled={!hasLoadedClip}
                onValueChange={([v]) => setEditorSmoothing(v, true)}
                aria-label="Animation smoothing"
              />
            </div>
            <span className="font-mono-tabular text-[11px] text-[var(--mf-text)] w-8">
              {Math.round(editorSmoothing * 100)}%
            </span>
          </div>

          <Tooltip content="Undo edit">
            <Button
              size="icon-sm"
              variant="secondary"
              disabled={undoStack.length === 0}
              onClick={undo}
              aria-label="Undo edit"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <Tooltip content="Redo edit">
            <Button
              size="icon-sm"
              variant="secondary"
              disabled={redoStack.length === 0}
              onClick={redo}
              aria-label="Redo edit"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <Button size="sm" variant="secondary" disabled={!hasLoadedClip} onClick={resetEdits}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>

          <Button
            size="sm"
            variant="primary"
            disabled={mode === 'live' && (!activeLiveRec || !recordingsAvailable)}
            onClick={() => void handleSaveAnimation()}
          >
            <Save className="h-3.5 w-3.5" />
            Save Animation
          </Button>
        </div>
      </div>

      {(saveNotice || storageError) && (
        <div
          className={`border-b border-[var(--mf-border)] px-4 py-1 text-xs font-medium ${
            saveNotice?.isError || (!saveNotice && storageError)
              ? 'bg-[#D93829]/10 text-[#D93829]'
              : 'bg-[#B9F568]/15 text-[#4D8B16] dark:text-[#B9F568]'
          }`}
        >
          {saveNotice?.text ?? storageError}
        </div>
      )}

      {/* 3D Viewport */}
      <div className="relative flex-1 min-h-[240px]">
        <StudioCanvas
          cameraPreset={cameraPreset}
          cameraResetNonce={cameraResetNonce}
          showFloorGrid={showFloorGrid}
          drivePlayback={hasLoadedClip}
        >
          {mode === 'preview' && <ArticulatedAvatar
            frame={frame}
            avatarId={selectedAvatarId}
            showHands={handTracking}
            showFace={faceTracking}
            smoothing={editorSmoothing}
          />}
          {showJoints && frame && (
            <SkeletonVisualizer landmarks={frame.landmarks} showBones showJoints opacity={0.65} />
          )}
        </StudioCanvas>

        {mode === 'live' && !activeLiveRec ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded-lg border border-[var(--mf-border-strong)] bg-[var(--mf-surface-elevated)]/95 px-5 py-4 text-center shadow-lg">
              <p className="font-display text-xs font-semibold text-[var(--mf-text)]">
                {recordingsAvailable ? 'No Live Recording Selected' : 'Live Editing Unavailable'}
              </p>
              <p className="mt-1 max-w-xs text-[11px] text-[var(--mf-text-muted)]">
                {recordingsAvailable ? 'Select a completed Live AI recording or open one from Motion Library.' : 'Switch to Preview Mode to edit demonstration animations.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="pointer-events-none absolute left-3 top-3 rounded bg-[#181818]/80 px-2.5 py-1 font-mono-tabular text-[11px] text-[#F5F4F0] border border-[#3A3A3A]">
            Trim Range: F{trimStartFrame} – F{trimEndFrame} ({((trimEndFrame - trimStartFrame + 1) / Math.max(1, fps)).toFixed(2)}s)
          </div>
        )}
      </div>

      {/* Full Multi-Track Timeline */}
      {hasLoadedClip && <TimelinePanel showTracks sourceLabel={sourceLabel} />}
    </div>
  );
};
