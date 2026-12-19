import { useMemo } from 'react';
import type { MotionFrame } from '@/src/types/motion';
import { getPreviewSequenceFrames } from '@/src/data/previewMotions';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import {
  applyCalibrationOffsetToFrame,
  createNeutralPoseRotations,
  getTemporallySmoothedFrame,
} from '@/src/utils/kinematics';

export function useActiveFrame(): {
  frame: MotionFrame | null;
  frames: MotionFrame[];
  sourceLabel: 'Preview Demo' | 'Live AI';
} {
  const activePage = useStudioStore((s) => s.activePage);
  const mode = useStudioStore((s) => s.mode);
  const liveLatestFrame = useStudioStore((s) => s.liveLatestFrame);
  const motionSmoothing = useStudioStore((s) => s.motionSmoothing);
  const bodyTracking = useStudioStore((s) => s.bodyTracking);
  const calibrationOffset = useStudioStore((s) => s.calibrationOffset);

  const previewSequenceId = usePlaybackStore((s) => s.previewSequenceId);
  const activeRecordingId = usePlaybackStore((s) => s.activeRecordingId);
  const currentFrameIndex = usePlaybackStore((s) => s.currentFrameIndex);
  const editorSmoothing = usePlaybackStore((s) => s.editorSmoothing);

  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const loadedLiveMotions = useLibraryStore((s) => s.loadedLiveMotions);

  // Strict mode isolation: Preview mode only reads preview sources; Live mode only reads live sources
  const frames = useMemo(() => {
    if (mode === 'live') {
      if (activeRecordingId) {
        const liveRec = loadedLiveMotions[activeRecordingId];
        return liveRec?.frames ?? [];
      }
      return liveLatestFrame ? [liveLatestFrame] : [];
    }

    if (activeRecordingId) {
      const previewRec = previewRecordings.find((r) => r.id === activeRecordingId);
      if (previewRec && previewRec.frames.length > 0) return previewRec.frames;
    }
    return getPreviewSequenceFrames(previewSequenceId);
  }, [mode, activeRecordingId, previewRecordings, loadedLiveMotions, previewSequenceId, liveLatestFrame]);

  const effectiveSmoothing = activePage === 'animation-editor' ? editorSmoothing : motionSmoothing;

  const resolvedFrame = useMemo(() => {
    if (mode === 'live' && !activeRecordingId) {
      if (!liveLatestFrame) return null;
      return bodyTracking
        ? liveLatestFrame
        : { ...liveLatestFrame, rotations: createNeutralPoseRotations('a-pose') };
    }

    if (frames.length === 0) return null;
    const idx = Math.max(0, Math.min(frames.length - 1, Math.floor(currentFrameIndex)));
    const smoothed = getTemporallySmoothedFrame(frames, idx, effectiveSmoothing);
    if (!smoothed) return null;

    const calibrated = mode === 'preview' ? applyCalibrationOffsetToFrame(smoothed, calibrationOffset) : smoothed;
    if (!bodyTracking) {
      return {
        ...calibrated,
        rotations: createNeutralPoseRotations('a-pose'),
      };
    }
    return calibrated;
  }, [
    mode,
    activeRecordingId,
    liveLatestFrame,
    frames,
    currentFrameIndex,
    effectiveSmoothing,
    calibrationOffset,
    bodyTracking,
  ]);

  return {
    frame: resolvedFrame,
    frames,
    sourceLabel: mode === 'live' ? 'Live AI' : 'Preview Demo',
  };
}
