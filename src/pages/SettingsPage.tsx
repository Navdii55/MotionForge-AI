import React, { useState } from 'react';
import { RefreshCw, RotateCcw, Settings, Trash2 } from 'lucide-react';
import { AVATAR_PRESETS } from '@/src/data/avatars';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Slider } from '@/src/components/ui/slider';
import { Switch } from '@/src/components/ui/switch';
import { backendEndpoint } from '@/src/services/apiClient';
import { defaultTracking } from '@/src/types/tracking';
import { LiveTrackingControls } from '@/src/studio/LiveTrackingControls';

export const SettingsPage: React.FC = () => {
  const settings = useSettingsStore();
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const mode = useStudioStore((s) => s.mode);
  const backendLocked = useStudioStore((s) => !!s.liveSessionId || !!s.liveBusy);
  const backendVersion = useStudioStore((s) => s.backendVersion);
  const checkBackendHealth = useStudioStore((s) => s.checkBackendHealth);
  const setAvatarConfig = useStudioStore((s) => s.setAvatarConfig);

  const clearAllPreviewData = useLibraryStore((s) => s.clearAllPreviewData);
  const restoreSeedPreviewRecordings = useLibraryStore((s) => s.restoreSeedPreviewRecordings);
  const storageError = useLibraryStore((s) => s.storageError);

  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const showNotice = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 3500);
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Settings className="h-4 w-4 text-[#FF642E]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
            Studio Settings
          </span>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={backendLocked}
          onClick={() => {
            settings.resetSettings();
            useStudioStore.getState().setLiveDefaults(defaultTracking);
            showNotice('All studio preferences reset to defaults.');
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Settings
        </Button>
      </div>

      {(notice || storageError) && (
        <div
          className={`rounded-md border px-4 py-2 text-xs ${
            notice?.isError || (!notice && storageError)
              ? 'border-[#D93829]/60 bg-[#D93829]/10 text-[#D93829]'
              : 'border-[#B9F568]/60 bg-[#B9F568]/15 text-[#4D8B16] dark:text-[#B9F568]'
          }`}
        >
          {notice?.text ?? storageError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Capture & Tracking Defaults */}
        <section className="flex flex-col gap-3.5 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-4 text-xs">
          <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
            Capture & Pose Pipeline
          </h2>

          {mode === 'live' ? <LiveTrackingControls defaultsOnly /> : <>
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="set-cam" className="text-[var(--mf-text-muted)]">
              Camera Source ID
            </label>
            <input
              id="set-cam"
              type="text"
              value={settings.cameraSource}
              onChange={(e) => settings.updateSetting('cameraSource', e.target.value)}
              className="h-8 w-44 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 font-mono-tabular text-xs"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--mf-text-muted)]">Capture Resolution</span>
            <Select
              value={settings.resolution}
              onValueChange={(v) => settings.updateSetting('resolution', v as typeof settings.resolution)}
            >
              <SelectTrigger className="w-44" aria-label="Default resolution">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="640x480">640 x 480</SelectItem>
                <SelectItem value="1280x720">1280 x 720 (HD)</SelectItem>
                <SelectItem value="1920x1080">1920 x 1080 (FHD)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--mf-text-muted)]">Target Frame Rate</span>
            <Select
              value={String(settings.targetFps)}
              onValueChange={(v) => settings.updateSetting('targetFps', Number(v) as 24 | 30 | 60)}
            >
              <SelectTrigger className="w-44" aria-label="Target FPS">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="24">24 FPS</SelectItem>
                <SelectItem value="30">30 FPS</SelectItem>
                <SelectItem value="60">60 FPS</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--mf-text-muted)]">Pose Landmarker Model</span>
            <Select
              value={settings.poseModel}
              onValueChange={(v) => settings.updateSetting('poseModel', v as typeof settings.poseModel)}
            >
              <SelectTrigger className="w-44" aria-label="Pose model selection">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mediapipe-lite">MediaPipe Lite</SelectItem>
                <SelectItem value="mediapipe-full">MediaPipe Full</SelectItem>
                <SelectItem value="mediapipe-heavy">MediaPipe Heavy</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[var(--mf-text-muted)]">Default One Euro Smoothing</span>
              <span className="font-mono-tabular">{Math.round(settings.motionSmoothing * 100)}%</span>
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={[settings.motionSmoothing]}
              onValueChange={([v]) => settings.updateSetting('motionSmoothing', v)}
              aria-label="Default smoothing"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[var(--mf-text-muted)]">Confidence Gate Threshold</span>
              <span className="font-mono-tabular">{settings.confidenceThreshold.toFixed(2)}</span>
            </div>
            <Slider
              min={0.1}
              max={0.95}
              step={0.05}
              value={[settings.confidenceThreshold]}
              onValueChange={([v]) => settings.updateSetting('confidenceThreshold', v)}
              aria-label="Default confidence threshold"
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="set-mirror" className="text-[var(--mf-text-muted)]">
              Mirror Camera Display
            </label>
            <Switch
              id="set-mirror"
              checked={settings.mirrorDisplay}
              onCheckedChange={(v) => settings.updateSetting('mirrorDisplay', v)}
            />
          </div>
          </>}
        </section>

        {/* Appearance, Backend & Privacy */}
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-4 text-xs">
            <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              Appearance & Avatar
            </h2>

            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--mf-text-muted)]">Studio Theme</span>
              <Select
                value={settings.theme}
                onValueChange={(v) => settings.updateSetting('theme', v as 'dark' | 'light')}
              >
                <SelectTrigger className="w-44" aria-label="Studio theme">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dark">Graphite Dark</SelectItem>
                  <SelectItem value="light">Ivory Light</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--mf-text-muted)]">Default Avatar</span>
              <Select
                value={settings.defaultAvatar}
                onValueChange={(v) => {
                  settings.updateSetting('defaultAvatar', v as typeof settings.defaultAvatar);
                  setAvatarConfig('selectedAvatarId', v as typeof settings.defaultAvatar);
                }}
              >
                <SelectTrigger className="w-44" aria-label="Default avatar">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AVATAR_PRESETS.map((av) => (
                    <SelectItem key={av.id} value={av.id}>
                      {av.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between">
              <label htmlFor="set-anim" className="text-[var(--mf-text-muted)]">
                UI Page & Panel Animations
              </label>
              <Switch
                id="set-anim"
                checked={settings.uiAnimations}
                onCheckedChange={(v) => settings.updateSetting('uiAnimations', v)}
              />
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-4 text-xs">
            <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              Python FastAPI Backend
            </h2>

            <div className="flex items-center gap-2">
              <input
                type="url"
                key={settings.backendUrl}
                defaultValue={settings.backendUrl}
                disabled={backendLocked}
                onBlur={(e) => {
                  try {
                    const origin = backendEndpoint(e.target.value.trim(), '/').origin;
                    if (origin !== settings.backendUrl) {
                      useStudioStore.setState({ backendStatus: 'disconnected', liveHealth: null, liveSnapshot: null, availableDevices: [] });
                      settings.updateSetting('backendUrl', origin);
                    }
                  } catch (error) {
                    e.target.value = settings.backendUrl;
                    showNotice(error instanceof Error ? error.message : 'Invalid backend origin.', true);
                  }
                }}
                aria-label="Backend URL"
                className="h-8 flex-1 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 font-mono-tabular text-xs"
              />
              <Button size="sm" variant="secondary" onClick={() => void checkBackendHealth()}>
                <RefreshCw className="h-3.5 w-3.5" />
                Test
              </Button>
            </div>
            <div className="text-[11px] text-[var(--mf-text-muted)]">
              Status: <strong className="text-[var(--mf-text)]">{backendStatus}</strong>
              {backendVersion ? ` (v${backendVersion})` : ''}
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-4 text-xs">
            <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              Local Storage & Privacy
            </h2>

            <div className="flex items-center justify-between">
              <label htmlFor="set-persist" className="text-[var(--mf-text-muted)]">
                Persist Preview Recordings (IndexedDB)
              </label>
              <Switch
                id="set-persist"
                checked={settings.persistPreviewLocal}
                onCheckedChange={(v) => settings.updateSetting('persistPreviewLocal', v)}
              />
            </div>

            <div className="flex items-center justify-between">
              <label htmlFor="set-noraw" className="text-[var(--mf-text-muted)]">
                Do Not Store Raw Video by Default
              </label>
              <Switch
                id="set-noraw"
                checked={settings.noRawVideoDefault}
                onCheckedChange={(v) => settings.updateSetting('noRawVideoDefault', v)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const ok = await restoreSeedPreviewRecordings();
                  if (ok) {
                    showNotice('Demonstration preview sequences restored.');
                  } else {
                    showNotice(
                      useLibraryStore.getState().storageError || 'Failed to persist demo fixtures in IndexedDB.',
                      true
                    );
                  }
                }}
              >
                Restore Demo Fixtures
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  const ok = await clearAllPreviewData();
                  if (ok) {
                    showNotice('Cleared local IndexedDB preview recordings and export history.');
                  } else {
                    showNotice(
                      useLibraryStore.getState().storageError || 'Failed to clear IndexedDB storage.',
                      true
                    );
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Local Storage
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
