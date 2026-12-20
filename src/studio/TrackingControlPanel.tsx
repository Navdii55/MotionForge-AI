import React, { useState } from 'react';
import { Check, Crosshair, PanelRightClose, PanelRightOpen, RotateCcw } from 'lucide-react';
import type { MotionFrame } from '@/src/types/motion';
import { AVATAR_PRESETS } from '@/src/data/avatars';
import { hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Slider } from '@/src/components/ui/slider';
import { Switch } from '@/src/components/ui/switch';

interface TrackingControlPanelProps {
  currentFrame?: MotionFrame | null;
}

export const TrackingControlPanel: React.FC<TrackingControlPanelProps> = ({ currentFrame = null }) => {
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const bodyAvailable = useStudioStore((s) => hasLiveCapability(s, 'pose_landmarker'));
  const handAvailable = useStudioStore((s) => hasLiveCapability(s, 'hand_landmarker'));
  const faceAvailable = useStudioStore((s) => hasLiveCapability(s, 'face_landmarker'));
  const calibrationAvailable = useStudioStore((s) => hasLiveCapability(s, 'calibration'));
  const rightPanelOpen = useStudioStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useStudioStore((s) => s.setRightPanelOpen);

  const bodyTracking = useStudioStore((s) => s.bodyTracking);
  const handTracking = useStudioStore((s) => s.handTracking);
  const faceTracking = useStudioStore((s) => s.faceTracking);
  const motionSmoothing = useStudioStore((s) => s.motionSmoothing);
  const confidenceThreshold = useStudioStore((s) => s.confidenceThreshold);
  const showJoints = useStudioStore((s) => s.showJoints);
  const showFloorGrid = useStudioStore((s) => s.showFloorGrid);
  const trackingQuality = useStudioStore((s) => s.trackingQuality);
  const isCalibrated = useStudioStore((s) => s.isCalibrated);
  const selectedAvatarId = useStudioStore((s) => s.selectedAvatarId);
  const liveCaptureActive = useStudioStore((s) => s.liveCaptureActive);

  const setTrackingControl = useStudioStore((s) => s.setTrackingControl);
  const setAvatarConfig = useStudioStore((s) => s.setAvatarConfig);
  const calibrateSession = useStudioStore((s) => s.calibrateSession);
  const clearCalibration = useStudioStore((s) => s.clearCalibration);

  const [calibNotice, setCalibNotice] = useState<string | null>(null);

  const liveBackendOffline = mode === 'live' && backendStatus !== 'connected';
  const bodyUnavailable = mode === 'live' && !bodyAvailable;
  const handUnavailable = mode === 'live' && !handAvailable;
  const faceUnavailable = mode === 'live' && !faceAvailable;
  const qualityDisabled = mode === 'preview' || bodyUnavailable;
  const calibrateDisabled =
    mode === 'live'
      ? !liveCaptureActive || !calibrationAvailable
      : !currentFrame;

  const handleCalibrate = async () => {
    const res = await calibrateSession(currentFrame);
    setCalibNotice(res.message);
    window.setTimeout(() => setCalibNotice(null), 3500);
  };

  if (!rightPanelOpen) {
    return (
      <div className="flex h-full flex-col items-center border-l border-[var(--mf-border)] bg-[var(--mf-surface)] p-1.5">
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={() => setRightPanelOpen(true)}
          aria-label="Expand tracking controls"
        >
          <PanelRightOpen className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-l border-[var(--mf-border)] bg-[var(--mf-surface)] overflow-y-auto">
      <div className="flex items-center justify-between border-b border-[var(--mf-border)] px-3.5 py-2.5">
        <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
          Tracking Controls
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={() => setRightPanelOpen(false)}
          aria-label="Collapse tracking controls"
        >
          <PanelRightClose className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex flex-col gap-4 p-3.5 text-xs">
        {liveBackendOffline && (
          <div className="rounded-md border border-[#D93829]/50 bg-[#D93829]/10 p-2.5 text-[11px] text-[var(--mf-text)]">
            Python backend disconnected. Live tracking controls are locked until connection is restored.
          </div>
        )}

        {/* Modalities */}
        <section className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold text-[var(--mf-text-muted)]">Tracking Pipelines</div>

          <div className="flex items-center justify-between">
            <label htmlFor="ctrl-body" className="text-[var(--mf-text)]">
              Body Tracking (33 pts)
            </label>
            <Switch
              id="ctrl-body"
              checked={bodyTracking}
              disabled={bodyUnavailable}
              onCheckedChange={(v) => setTrackingControl('bodyTracking', v)}
            />
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between">
              <label htmlFor="ctrl-hands" className="text-[var(--mf-text)]">
                Hand Tracking
              </label>
              <Switch
                id="ctrl-hands"
                checked={handTracking}
                disabled={handUnavailable}
                onCheckedChange={(v) => setTrackingControl('handTracking', v)}
              />
            </div>
            {handUnavailable && (
              <span className="text-[10px] text-[var(--mf-text-subtle)]">
                Requires connected Python hand landmarker
              </span>
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between">
              <label htmlFor="ctrl-face" className="text-[var(--mf-text)]">
                Face Blendshapes
              </label>
              <Switch
                id="ctrl-face"
                checked={faceTracking}
                disabled={faceUnavailable}
                onCheckedChange={(v) => setTrackingControl('faceTracking', v)}
              />
            </div>
            {faceUnavailable && (
              <span className="text-[10px] text-[var(--mf-text-subtle)]">
                Requires connected Python face landmarker
              </span>
            )}
          </div>
        </section>

        <div className="h-px bg-[var(--mf-border)]" />

        {/* Filtering & Confidence */}
        <section className="flex flex-col gap-3">
          <div className="text-[11px] font-semibold text-[var(--mf-text-muted)]">Signal Filtering</div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[var(--mf-text)]">Motion Smoothing</span>
              <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                {Math.round(motionSmoothing * 100)}%
              </span>
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={[motionSmoothing]}
              disabled={bodyUnavailable}
              onValueChange={([v]) => setTrackingControl('motionSmoothing', v)}
              aria-label="Motion smoothing"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[var(--mf-text)]">Confidence Gate</span>
              <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                {confidenceThreshold.toFixed(2)}
              </span>
            </div>
            <Slider
              min={0.1}
              max={0.95}
              step={0.05}
              value={[confidenceThreshold]}
              disabled={bodyUnavailable}
              onValueChange={([v]) => setTrackingControl('confidenceThreshold', v)}
              aria-label="Tracking confidence threshold"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[var(--mf-text)]">Tracking Quality</span>
            <Select
              value={trackingQuality}
              disabled={qualityDisabled}
              onValueChange={(v) => setTrackingControl('trackingQuality', v as typeof trackingQuality)}
            >
              <SelectTrigger aria-label="Tracking quality">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lite">Lite (Low Latency CPU)</SelectItem>
                <SelectItem value="balanced">Balanced (Default)</SelectItem>
                <SelectItem value="high">High Accuracy</SelectItem>
              </SelectContent>
            </Select>
            {mode === 'preview' && (
              <span className="text-[10px] text-[var(--mf-text-subtle)]">
                Inference quality applies in Live AI mode only
              </span>
            )}
          </div>
        </section>

        <div className="h-px bg-[var(--mf-border)]" />

        {/* Scene & Avatar */}
        <section className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold text-[var(--mf-text-muted)]">Avatar & Viewport</div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[var(--mf-text)]">Active Avatar</span>
            <Select
              value={selectedAvatarId}
              onValueChange={(v) => setAvatarConfig('selectedAvatarId', v as typeof selectedAvatarId)}
            >
              <SelectTrigger aria-label="Avatar selection">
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
            <label htmlFor="ctrl-joints" className="text-[var(--mf-text)]">
              Joint Landmarks
            </label>
            <Switch
              id="ctrl-joints"
              checked={showJoints}
              onCheckedChange={(v) => setTrackingControl('showJoints', v)}
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="ctrl-grid" className="text-[var(--mf-text)]">
              Floor Grid
            </label>
            <Switch
              id="ctrl-grid"
              checked={showFloorGrid}
              onCheckedChange={(v) => setTrackingControl('showFloorGrid', v)}
            />
          </div>
        </section>

        <div className="h-px bg-[var(--mf-border)]" />

        {/* Calibration */}
        <section className="flex flex-col gap-2">
          <Button
            variant={isCalibrated ? 'tracking' : 'secondary'}
            size="md"
            disabled={calibrateDisabled}
            onClick={() => void handleCalibrate()}
            className="w-full"
          >
            {isCalibrated ? <Check className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}
            {isCalibrated ? 'Recalibrate Neutral Pose' : 'Calibrate Neutral Pose'}
          </Button>
          {isCalibrated && mode === 'preview' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearCalibration}
              className="w-full text-[11px]"
            >
              <RotateCcw className="h-3 w-3" />
              Clear Calibration Offset
            </Button>
          )}
          {calibNotice && (
            <p className="text-[11px] text-[var(--mf-text-muted)] leading-snug">{calibNotice}</p>
          )}
        </section>
      </div>
    </aside>
  );
};
