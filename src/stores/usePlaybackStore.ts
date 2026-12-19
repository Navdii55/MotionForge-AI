import { create } from 'zustand';
import type { PreviewSequenceId } from '@/src/types/studio';
import { getPreviewSequenceFrames } from '@/src/data/previewMotions';

interface EditSnapshot {
  trimStartFrame: number;
  trimEndFrame: number;
  smoothing: number;
}

export interface PlaybackState {
  previewSequenceId: PreviewSequenceId;
  activeRecordingId: string | null; // null = playing built-in preview sequence
  isPlaying: boolean;
  currentFrameIndex: number;
  totalFrames: number;
  fps: number;
  playbackSpeed: number;
  loop: boolean;
  trimStartFrame: number;
  trimEndFrame: number;
  timelineZoom: number;
  editorSmoothing: number;

  undoStack: EditSnapshot[];
  redoStack: EditSnapshot[];

  setPreviewSequence: (id: PreviewSequenceId) => void;
  loadRecordingFrames: (recordingId: string, totalFrames: number, fps: number, trimStartFrame?: number, trimEndFrame?: number, smoothing?: number) => void;
  clearActiveRecording: () => void;
  setPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  stopPlayback: () => void;
  setFrameIndex: (index: number) => void;
  stepFrame: (delta: number) => void;
  advancePlayback: (deltaSec: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  setLoop: (loop: boolean) => void;
  setTrimRange: (startFrame: number, endFrame: number, pushHistory?: boolean) => void;
  setEditorSmoothing: (smoothing: number, pushHistory?: boolean) => void;
  setTimelineZoom: (zoom: number) => void;
  resetEdits: () => void;
  undo: () => void;
  redo: () => void;
}

const initialFrames = getPreviewSequenceFrames('walking');

export const usePlaybackStore = create<PlaybackState>((set, get) => ({
  previewSequenceId: 'walking',
  activeRecordingId: null,
  isPlaying: true,
  currentFrameIndex: 0,
  totalFrames: initialFrames.length,
  fps: 30,
  playbackSpeed: 1,
  loop: true,
  trimStartFrame: 0,
  trimEndFrame: initialFrames.length - 1,
  timelineZoom: 1,
  editorSmoothing: 0.65,
  undoStack: [],
  redoStack: [],

  setPreviewSequence: (id) => {
    const frames = getPreviewSequenceFrames(id);
    set({
      previewSequenceId: id,
      activeRecordingId: null,
      currentFrameIndex: 0,
      totalFrames: frames.length,
      fps: 30,
      trimStartFrame: 0,
      trimEndFrame: frames.length - 1,
      undoStack: [],
      redoStack: [],
    });
  },

  loadRecordingFrames: (recordingId, totalFrames, fps, trimStartFrame = 0, trimEndFrame, smoothing = 0.65) => {
    const end = trimEndFrame !== undefined ? Math.min(totalFrames - 1, trimEndFrame) : Math.max(0, totalFrames - 1);
    const start = Math.max(0, Math.min(trimStartFrame, end));
    set({
      activeRecordingId: recordingId,
      currentFrameIndex: start,
      totalFrames: Math.max(1, totalFrames),
      fps: fps || 30,
      trimStartFrame: start,
      trimEndFrame: end,
      editorSmoothing: smoothing,
      undoStack: [],
      redoStack: [],
    });
  },

  clearActiveRecording: () => {
    const frames = getPreviewSequenceFrames(get().previewSequenceId);
    set({
      activeRecordingId: null,
      currentFrameIndex: 0,
      totalFrames: frames.length,
      fps: 30,
      trimStartFrame: 0,
      trimEndFrame: frames.length - 1,
      undoStack: [],
      redoStack: [],
    });
  },

  setPlaying: (isPlaying) => set({ isPlaying }),
  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),

  stopPlayback: () =>
    set((s) => ({
      isPlaying: false,
      currentFrameIndex: s.trimStartFrame,
    })),

  setFrameIndex: (index) => {
    const { trimStartFrame, trimEndFrame, totalFrames } = get();
    const minF = Math.max(0, trimStartFrame);
    const maxF = Math.min(totalFrames - 1, trimEndFrame);
    const clamped = Math.max(minF, Math.min(maxF, index));
    set({ currentFrameIndex: clamped });
  },

  stepFrame: (delta) => {
    const { currentFrameIndex, trimStartFrame, trimEndFrame } = get();
    const next = Math.round(currentFrameIndex) + delta;
    if (next > trimEndFrame) {
      set({ currentFrameIndex: trimStartFrame, isPlaying: false });
    } else if (next < trimStartFrame) {
      set({ currentFrameIndex: trimEndFrame, isPlaying: false });
    } else {
      set({ currentFrameIndex: next, isPlaying: false });
    }
  },

  advancePlayback: (deltaSec) => {
    const { isPlaying, currentFrameIndex, fps, playbackSpeed, trimStartFrame, trimEndFrame, loop } = get();
    if (!isPlaying || trimEndFrame <= trimStartFrame) return;

    const frameDelta = deltaSec * fps * playbackSpeed;
    let next = currentFrameIndex + frameDelta;
    if (next > trimEndFrame) {
      if (loop) {
        const span = trimEndFrame - trimStartFrame + 1;
        next = trimStartFrame + ((next - trimStartFrame) % span);
      } else {
        set({ currentFrameIndex: trimEndFrame, isPlaying: false });
        return;
      }
    }
    set({ currentFrameIndex: next });
  },

  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
  setLoop: (loop) => set({ loop }),

  setTrimRange: (startFrame, endFrame, pushHistory = true) => {
    const s = get();
    const maxIdx = Math.max(0, s.totalFrames - 1);
    const start = Math.max(0, Math.min(startFrame, maxIdx));
    const end = Math.max(start, Math.min(endFrame, maxIdx));

    const nextStack = pushHistory
      ? [
          ...s.undoStack.slice(-19),
          { trimStartFrame: s.trimStartFrame, trimEndFrame: s.trimEndFrame, smoothing: s.editorSmoothing },
        ]
      : s.undoStack;

    const clampedFrame = Math.max(start, Math.min(end, s.currentFrameIndex));
    set({
      trimStartFrame: start,
      trimEndFrame: end,
      currentFrameIndex: clampedFrame,
      undoStack: nextStack,
      redoStack: pushHistory ? [] : s.redoStack,
    });
  },

  setEditorSmoothing: (smoothing, pushHistory = true) => {
    const s = get();
    const nextStack = pushHistory
      ? [
          ...s.undoStack.slice(-19),
          { trimStartFrame: s.trimStartFrame, trimEndFrame: s.trimEndFrame, smoothing: s.editorSmoothing },
        ]
      : s.undoStack;
    set({
      editorSmoothing: smoothing,
      undoStack: nextStack,
      redoStack: pushHistory ? [] : s.redoStack,
    });
  },

  setTimelineZoom: (timelineZoom) => set({ timelineZoom: Math.max(1, Math.min(4, timelineZoom)) }),

  resetEdits: () => {
    const s = get();
    set({
      undoStack: [
        ...s.undoStack.slice(-19),
        { trimStartFrame: s.trimStartFrame, trimEndFrame: s.trimEndFrame, smoothing: s.editorSmoothing },
      ],
      redoStack: [],
      trimStartFrame: 0,
      trimEndFrame: Math.max(0, s.totalFrames - 1),
      editorSmoothing: 0.65,
      playbackSpeed: 1,
      currentFrameIndex: 0,
    });
  },

  undo: () => {
    const s = get();
    if (s.undoStack.length === 0) return;
    const prev = s.undoStack[s.undoStack.length - 1];
    const current: EditSnapshot = {
      trimStartFrame: s.trimStartFrame,
      trimEndFrame: s.trimEndFrame,
      smoothing: s.editorSmoothing,
    };
    set({
      trimStartFrame: prev.trimStartFrame,
      trimEndFrame: prev.trimEndFrame,
      editorSmoothing: prev.smoothing,
      currentFrameIndex: Math.max(prev.trimStartFrame, Math.min(prev.trimEndFrame, s.currentFrameIndex)),
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, current],
    });
  },

  redo: () => {
    const s = get();
    if (s.redoStack.length === 0) return;
    const next = s.redoStack[s.redoStack.length - 1];
    const current: EditSnapshot = {
      trimStartFrame: s.trimStartFrame,
      trimEndFrame: s.trimEndFrame,
      smoothing: s.editorSmoothing,
    };
    set({
      trimStartFrame: next.trimStartFrame,
      trimEndFrame: next.trimEndFrame,
      editorSmoothing: next.smoothing,
      currentFrameIndex: Math.max(next.trimStartFrame, Math.min(next.trimEndFrame, s.currentFrameIndex)),
      undoStack: [...s.undoStack, current],
      redoStack: s.redoStack.slice(0, -1),
    });
  },
}));
