import { create } from 'zustand';
import type { RecordingMetadata } from '@/src/types/api';
import type { ExportHistoryItem, RecordingSession } from '@/src/types/motion';
import { createSeedPreviewRecordings } from '@/src/data/previewMotions';
import {
  clearPreviewRecordingsDb,
  deletePreviewRecordingFromDb,
  loadExportHistoryFromDb,
  loadPreviewRecordingsFromDb,
  saveExportHistoryToDb,
  savePreviewRecordingToDb,
} from '@/src/utils/localDb';
import { apiClient } from '@/src/services/apiClient';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';

export interface LibraryState {
  previewRecordings: RecordingSession[];
  liveRecordings: RecordingMetadata[];
  loadedLiveMotions: Record<string, RecordingSession>;
  exportHistory: ExportHistoryItem[];
  initialized: boolean;
  loadingLive: boolean;
  liveLoadError: string | null;
  storageAvailable: boolean;
  storageError: string | null;

  clearStorageError: () => void;
  initializeLibrary: () => Promise<void>;
  savePreviewRecording: (recording: RecordingSession) => Promise<boolean>;
  renamePreviewRecording: (id: string, name: string) => Promise<boolean>;
  deletePreviewRecording: (id: string) => Promise<boolean>;
  restoreSeedPreviewRecordings: () => Promise<boolean>;
  clearAllPreviewData: () => Promise<boolean>;

  fetchLiveRecordings: () => Promise<void>;
  fetchLiveRecordingMotion: (meta: RecordingMetadata) => Promise<RecordingSession | null>;
  renameLiveRecording: (id: string, name: string) => Promise<void>;
  deleteLiveRecording: (id: string) => Promise<void>;

  addExportHistory: (item: ExportHistoryItem) => Promise<boolean>;
}

function toStorageMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  previewRecordings: [],
  liveRecordings: [],
  loadedLiveMotions: {},
  exportHistory: [],
  initialized: false,
  loadingLive: false,
  liveLoadError: null,
  storageAvailable: true,
  storageError: null,

  clearStorageError: () => set({ storageError: null }),

  initializeLibrary: async () => {
    if (get().initialized) return;
    const persistLocal = useSettingsStore.getState().persistPreviewLocal;

    if (!persistLocal) {
      set({
        previewRecordings: createSeedPreviewRecordings().sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        ),
        exportHistory: [],
        initialized: true,
        storageAvailable: true,
        storageError: null,
      });
      return;
    }

    try {
      const [storedRecs, storedExports] = await Promise.all([
        loadPreviewRecordingsFromDb(),
        loadExportHistoryFromDb(),
      ]);

      let recs = storedRecs;
      let seedError: string | null = null;
      if (recs.length === 0) {
        recs = createSeedPreviewRecordings();
        try {
          for (const r of recs) {
            await savePreviewRecordingToDb(r);
          }
        } catch (err) {
          seedError = toStorageMessage(err, 'Failed to seed preview fixtures into IndexedDB.');
        }
      }

      set({
        previewRecordings: recs.sort((a, b) => b.created_at.localeCompare(a.created_at)),
        exportHistory: storedExports.sort((a, b) => b.created_at.localeCompare(a.created_at)),
        initialized: true,
        storageAvailable: seedError === null,
        storageError: seedError,
      });
    } catch (err) {
      const msg = toStorageMessage(
        err,
        'IndexedDB is unavailable; preview recordings will only exist in memory for this session.'
      );
      set({
        previewRecordings: createSeedPreviewRecordings().sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        ),
        exportHistory: [],
        initialized: true,
        storageAvailable: false,
        storageError: msg,
      });
    }
  },

  savePreviewRecording: async (recording) => {
    const persistLocal = useSettingsStore.getState().persistPreviewLocal;
    if (persistLocal) {
      try {
        await savePreviewRecordingToDb(recording);
      } catch (err) {
        set({
          storageAvailable: false,
          storageError: toStorageMessage(err, 'Failed to persist preview recording to IndexedDB.'),
        });
        return false;
      }
    }

    set((s) => {
      const exists = s.previewRecordings.some((r) => r.id === recording.id);
      const next = exists
        ? s.previewRecordings.map((r) => (r.id === recording.id ? recording : r))
        : [recording, ...s.previewRecordings];
      return {
        previewRecordings: next,
        storageAvailable: true,
        storageError: null,
      };
    });
    return true;
  },

  renamePreviewRecording: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const existing = get().previewRecordings.find((r) => r.id === id);
    if (!existing) return false;
    const updated = { ...existing, name: trimmed };

    if (useSettingsStore.getState().persistPreviewLocal) {
      try {
        await savePreviewRecordingToDb(updated);
      } catch (err) {
        set({
          storageAvailable: false,
          storageError: toStorageMessage(err, 'Failed to rename recording in IndexedDB.'),
        });
        return false;
      }
    }

    set((s) => ({
      previewRecordings: s.previewRecordings.map((r) => (r.id === id ? updated : r)),
      storageError: null,
    }));
    return true;
  },

  deletePreviewRecording: async (id) => {
    if (useSettingsStore.getState().persistPreviewLocal) {
      try {
        await deletePreviewRecordingFromDb(id);
      } catch (err) {
        set({
          storageAvailable: false,
          storageError: toStorageMessage(err, 'Failed to delete recording from IndexedDB.'),
        });
        return false;
      }
    }

    set((s) => ({
      previewRecordings: s.previewRecordings.filter((r) => r.id !== id),
      storageError: null,
    }));
    return true;
  },

  restoreSeedPreviewRecordings: async () => {
    const seeds = createSeedPreviewRecordings();
    if (useSettingsStore.getState().persistPreviewLocal) {
      try {
        for (const r of seeds) {
          await savePreviewRecordingToDb(r);
        }
      } catch (err) {
        set({
          storageAvailable: false,
          storageError: toStorageMessage(err, 'Failed to restore demo fixtures in IndexedDB.'),
        });
        return false;
      }
    }

    set({
      previewRecordings: seeds,
      storageAvailable: true,
      storageError: null,
    });
    return true;
  },

  clearAllPreviewData: async () => {
    try {
      await clearPreviewRecordingsDb();
      set({
        previewRecordings: [],
        exportHistory: [],
        storageAvailable: true,
        storageError: null,
      });
      return true;
    } catch (err) {
      set({
        storageAvailable: false,
        storageError: toStorageMessage(err, 'Failed to clear IndexedDB storage.'),
      });
      return false;
    }
  },

  fetchLiveRecordings: async () => {
    if (!hasLiveCapability(useStudioStore.getState(), 'recordings')) return;
    set({ loadingLive: true, liveLoadError: null });
    try {
      const res = await apiClient.getRecordings(1, 100);
      set({ liveRecordings: res.items, loadingLive: false });
    } catch (err) {
      set({
        loadingLive: false,
        liveLoadError: err instanceof Error ? err.message : 'Unable to fetch backend recordings',
      });
    }
  },

  fetchLiveRecordingMotion: async (meta) => {
    if (!hasLiveCapability(useStudioStore.getState(), 'recordings')) return null;
    const cached = get().loadedLiveMotions[meta.id];
    if (cached) return cached;
    try {
      const data = await apiClient.getRecordingMotion(meta.id);
      const session: RecordingSession = {
        id: meta.id,
        name: meta.name,
        source: 'live',
        duration_ms: meta.duration_ms,
        frame_count: data.frames.length,
        fps: data.fps || 30,
        created_at: meta.created_at,
        trim_start_ms: 0,
        trim_end_ms: meta.duration_ms,
        smoothing_applied: 0.5,
        frames: data.frames,
        has_hands: true,
        has_face: false,
      };
      set((s) => ({
        loadedLiveMotions: { ...s.loadedLiveMotions, [meta.id]: session },
        liveLoadError: null,
      }));
      return session;
    } catch (err) {
      set({
        liveLoadError: err instanceof Error ? err.message : 'Unable to fetch recording frames',
      });
      return null;
    }
  },

  renameLiveRecording: async (id, name) => {
    if (!hasLiveCapability(useStudioStore.getState(), 'recordings')) throw new Error('Live recordings are unavailable.');
    const updated = await apiClient.renameRecording(id, name.trim());
    set((s) => ({
      liveRecordings: s.liveRecordings.map((r) => (r.id === id ? updated : r)),
    }));
  },

  deleteLiveRecording: async (id) => {
    if (!hasLiveCapability(useStudioStore.getState(), 'recordings')) throw new Error('Live recordings are unavailable.');
    await apiClient.deleteRecording(id);
    set((s) => {
      const nextLoaded = { ...s.loadedLiveMotions };
      delete nextLoaded[id];
      return {
        liveRecordings: s.liveRecordings.filter((r) => r.id !== id),
        loadedLiveMotions: nextLoaded,
      };
    });
  },

  addExportHistory: async (item) => {
    let persisted = true;
    if (useSettingsStore.getState().persistPreviewLocal) {
      try {
        await saveExportHistoryToDb(item);
      } catch (err) {
        persisted = false;
        set({
          storageAvailable: false,
          storageError: toStorageMessage(
            err,
            'Export file downloaded, but saving history to IndexedDB failed.'
          ),
        });
      }
    }

    set((s) => ({
      exportHistory: [item, ...s.exportHistory],
      ...(persisted ? { storageError: null } : {}),
    }));
    return persisted;
  },
}));
