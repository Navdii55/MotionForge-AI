import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AvatarStyleId } from '@/src/types/avatar';
import type { ThemeMode } from '@/src/types/studio';
import { apiClient, getDefaultBackendUrl } from '@/src/services/apiClient';
import { defaultTracking } from '@/src/types/tracking';
import type { TrackingConfig } from '@/src/types/tracking';

export interface SettingsState {
  cameraSource: string;
  resolution: '640x480' | '1280x720' | '1920x1080';
  targetFps: 24 | 30 | 60;
  poseModel: 'mediapipe-lite' | 'mediapipe-full' | 'mediapipe-heavy';
  motionSmoothing: number; // 0..1
  confidenceThreshold: number; // 0.1..0.95
  mirrorDisplay: boolean;
  defaultAvatar: AvatarStyleId;
  theme: ThemeMode;
  uiAnimations: boolean;
  backendUrl: string;
  liveDefaults: TrackingConfig;
  persistPreviewLocal: boolean;
  retainRawLandmarks: boolean;
  noRawVideoDefault: boolean;

  updateSetting: <K extends keyof Omit<SettingsState, 'updateSetting' | 'resetSettings'>>(
    key: K,
    value: SettingsState[K]
  ) => void;
  resetSettings: () => void;
}

const DEFAULT_SETTINGS = {
  cameraSource: 'default-0',
  resolution: '1280x720' as const,
  targetFps: 30 as const,
  poseModel: 'mediapipe-lite' as const,
  motionSmoothing: 0.65,
  confidenceThreshold: 0.55,
  mirrorDisplay: true,
  defaultAvatar: 'vanguard-mk4' as AvatarStyleId,
  theme: 'dark' as ThemeMode,
  uiAnimations: true,
  backendUrl: getDefaultBackendUrl(),
  liveDefaults: defaultTracking,
  persistPreviewLocal: true,
  retainRawLandmarks: true,
  noRawVideoDefault: true,
};

export function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,

      updateSetting: (key, value) => {
        if (key === 'theme') {
          applyThemeToDom(value as ThemeMode);
        }
        if (key === 'backendUrl') {
          apiClient.setBaseUrl(String(value));
        }
        set({ [key]: value } as Partial<SettingsState>);
      },

      resetSettings: () => {
        applyThemeToDom(DEFAULT_SETTINGS.theme);
        apiClient.setBaseUrl(DEFAULT_SETTINGS.backendUrl);
        set({ ...DEFAULT_SETTINGS });
      },
    }),
    {
      name: 'motionforge_settings_v1',
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyThemeToDom(state.theme);
          apiClient.setBaseUrl(state.backendUrl);
        }
      },
    }
  )
);
