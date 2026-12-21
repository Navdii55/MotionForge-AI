import React from 'react';
import { Bone, Eye, RotateCcw, Tag } from 'lucide-react';
import { MEDIAPIPE_LANDMARKS } from '@/src/data/skeletonTopology';
import { PREVIEW_SEQUENCES } from '@/src/data/previewMotions';
import { useActiveFrame } from '@/src/hooks/useActiveFrame';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { SkeletonVisualizer } from '@/src/three/SkeletonVisualizer';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import { TimelinePanel } from '@/src/studio/TimelinePanel';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Switch } from '@/src/components/ui/switch';
import { LiveSkeleton } from '@/src/three/LiveSkeleton';
import { LiveJointInspector } from '@/src/studio/LiveJointInspector';

export const SkeletonStudioPage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const liveTracking = useStudioStore((s) => s.liveTrackingState);
  const liveSession = useStudioStore((s) => s.liveSessionId);
  const liveSmoothing = useStudioStore((s) => s.liveSnapshot?.configuration?.smoothing);
  const bodyVisible = useStudioStore((s) => s.bodyTracking);
  const handsVisible = useStudioStore((s) => s.showLiveHands);
  const selectedJointId = useStudioStore((s) => s.selectedJointId);
  const showJointLabels = useStudioStore((s) => s.showJointLabels);
  const showSkeleton = useStudioStore((s) => s.showSkeleton);
  const showFloorGrid = useStudioStore((s) => s.showFloorGrid);
  const showAxes = useStudioStore((s) => s.showAxes);
  const poseFilterView = useStudioStore((s) => s.poseFilterView);
  const confidenceThreshold = useStudioStore((s) => s.confidenceThreshold);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);

  const setSelectedJointId = useStudioStore((s) => s.setSelectedJointId);
  const setTrackingControl = useStudioStore((s) => s.setTrackingControl);
  const triggerCameraReset = useStudioStore((s) => s.triggerCameraReset);
  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);

  const previewSequenceId = usePlaybackStore((s) => s.previewSequenceId);
  const setPreviewSequence = usePlaybackStore((s) => s.setPreviewSequence);

  const { frame, sourceLabel } = useActiveFrame();

  const activeLandmarks =
    poseFilterView === 'raw' && frame?.raw_landmarks ? frame.raw_landmarks : frame?.landmarks ?? [];
  const selectedLandmark =
    activeLandmarks.find((lm) => lm.id === selectedJointId) ?? activeLandmarks[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Main 3D Skeleton Viewport */}
        <div className="flex flex-1 min-w-0 flex-col">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-3.5 py-2">
            <div className="flex items-center gap-2.5">
              <Bone className="h-4 w-4 text-[#FF642E]" />
              <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
                {mode === 'live' ? 'Body and Hand Skeleton' : '33-Landmark 3D Skeleton'}
              </span>
              <span className="text-[11px] text-[var(--mf-text-muted)]">
                · {sourceLabel}{mode === 'live' && ` · ${liveTracking.replace('_', ' ')}${liveSmoothing === 'off' ? ' · Smoothing off' : ''}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mode === 'preview' && (
                <Select
                  value={previewSequenceId}
                  onValueChange={(v) => setPreviewSequence(v as typeof previewSequenceId)}
                >
                  <SelectTrigger className="h-7 w-36 text-[11px]" aria-label="Preview motion sequence">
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
              )}

              <div className="flex items-center rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => setTrackingControl('poseFilterView', 'filtered')}
                  className={`rounded-sm px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                    poseFilterView === 'filtered'
                      ? 'bg-[#FF642E] text-white'
                      : 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)]'
                  }`}
                >
                  {mode === 'live' ? 'Stabilized' : 'Filtered'}
                </button>
                <button
                  type="button"
                  onClick={() => setTrackingControl('poseFilterView', 'raw')}
                  className={`rounded-sm px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                    poseFilterView === 'raw'
                      ? 'bg-[#FF642E] text-white'
                      : 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)]'
                  }`}
                >
                  {mode === 'live' ? 'Canonical' : 'Raw'}
                </button>
                {mode === 'live' && <button type="button" aria-pressed={poseFilterView === 'overlay'}
                  onClick={() => setTrackingControl('poseFilterView', 'overlay')}
                  className={`rounded-sm px-2 py-0.5 text-[11px] ${poseFilterView === 'overlay' ? 'bg-[#FF642E] text-white' : ''}`}>Compare</button>}
              </div>
              {mode === 'live' && <>
                <Button size="sm" variant={bodyVisible ? 'primary' : 'secondary'} onClick={() => setTrackingControl('bodyTracking', !bodyVisible)}>Body</Button>
                <Button size="sm" variant={handsVisible ? 'primary' : 'secondary'} onClick={() => setTrackingControl('showLiveHands', !handsVisible)}>Hands</Button>
                <Select value={cameraPreset} onValueChange={(v) => setCameraPreset(v as typeof cameraPreset)}>
                  <SelectTrigger className="h-7 w-28 text-xs" aria-label="Camera view"><SelectValue /></SelectTrigger>
                  <SelectContent>{['perspective', 'front', 'side', 'rear'].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent>
                </Select>
              </>}

              <Button
                size="sm"
                variant={showJointLabels ? 'primary' : 'secondary'}
                onClick={() => setTrackingControl('showJointLabels', !showJointLabels)}
              >
                <Tag className="h-3.5 w-3.5" />
                Labels
              </Button>

              <Button
                size="sm"
                variant={showSkeleton ? 'primary' : 'secondary'}
                onClick={() => setTrackingControl('showSkeleton', !showSkeleton)}
              >
                <Eye className="h-3.5 w-3.5" />
                Bones
              </Button>

              <Button size="sm" variant="secondary" onClick={triggerCameraReset}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Camera
              </Button>
            </div>
          </div>

          {/* 3D Canvas */}
          <div className="relative flex-1 min-h-0">
            <StudioCanvas
              cameraPreset={cameraPreset}
              cameraResetNonce={cameraResetNonce}
              showFloorGrid={showFloorGrid}
              showAxes={showAxes}
              drivePlayback={mode === 'preview'}
              liveSkeleton={mode === 'live'}
            >
              {mode === 'live' ? <LiveSkeleton view={poseFilterView} /> : activeLandmarks.length > 0 && (
                <SkeletonVisualizer
                  landmarks={activeLandmarks}
                  selectedJointId={selectedJointId}
                  onSelectJoint={setSelectedJointId}
                  showBones={showSkeleton}
                  showJoints
                  showLabels={showJointLabels}
                  confidenceThreshold={confidenceThreshold}
                />
              )}
            </StudioCanvas>

            {mode === 'live' && (!liveSession || ['no_person', 'stale', 'stopped', 'error'].includes(liveTracking)) && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="rounded-lg border border-[var(--mf-border-strong)] bg-[var(--mf-surface-elevated)]/95 px-5 py-4 text-center shadow-lg">
                  <p className="font-display text-xs font-semibold text-[var(--mf-text)]">
                    {liveSession ? `Tracking · ${liveTracking.replace('_', ' ')}` : 'No Live Pose Stream Active'}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--mf-text-muted)]">
                    {liveSession ? 'Waiting for valid landmarks.' : 'Start a session in Live Capture.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Joint Inspector */}
        <aside className="flex w-72 shrink-0 flex-col border-l border-[var(--mf-border)] bg-[var(--mf-surface)] overflow-y-auto">
          <div className="border-b border-[var(--mf-border)] px-3.5 py-2.5">
            <h2 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              Joint Inspector
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--mf-text-muted)]">
              {mode === 'preview' ? 'Demonstration world coordinates (RH Y-Up)' : 'Live canonical coordinates'}
            </p>
          </div>

          <div className="flex flex-col gap-3 p-3.5 text-xs">
            {/* Selected Joint Coordinates */}
            {mode === 'live' ? <LiveJointInspector /> : selectedLandmark ? (
              <div className="rounded-md border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-semibold text-[#FF642E]">
                    #{selectedLandmark.id} {selectedLandmark.name}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[#4D8B16] dark:text-[#B9F568]">
                    {(selectedLandmark.confidence * 100).toFixed(1)}%
                  </span>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono-tabular text-[11px]">
                  <div className="rounded bg-[var(--mf-bg)] p-1.5">
                    <div className="text-[10px] text-[var(--mf-text-subtle)]">X (m)</div>
                    <div className="font-semibold text-[var(--mf-text)]">
                      {selectedLandmark.world ? selectedLandmark.world[0].toFixed(3) : 'null'}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--mf-bg)] p-1.5">
                    <div className="text-[10px] text-[var(--mf-text-subtle)]">Y (m)</div>
                    <div className="font-semibold text-[var(--mf-text)]">
                      {selectedLandmark.world ? selectedLandmark.world[1].toFixed(3) : 'null'}
                    </div>
                  </div>
                  <div className="rounded bg-[var(--mf-bg)] p-1.5">
                    <div className="text-[10px] text-[var(--mf-text-subtle)]">Z (m)</div>
                    <div className="font-semibold text-[var(--mf-text)]">
                      {selectedLandmark.world ? selectedLandmark.world[2].toFixed(3) : 'null'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3 text-[11px] text-[var(--mf-text-muted)]">
                Click any landmark sphere in the 3D viewport or select from the list below.
              </div>
            )}

            {/* Viewport Helpers */}
            <div className="flex flex-col gap-2 border-y border-[var(--mf-border)] py-2.5">
              <div className="flex items-center justify-between">
                <label htmlFor="skel-axes" className="text-[var(--mf-text)]">
                  Show X/Y/Z Axes
                </label>
                <Switch
                  id="skel-axes"
                  checked={showAxes}
                  onCheckedChange={(v) => setTrackingControl('showAxes', v)}
                />
              </div>
              <div className="flex items-center justify-between">
                <label htmlFor="skel-grid" className="text-[var(--mf-text)]">
                  Floor Grid
                </label>
                <Switch
                  id="skel-grid"
                  checked={showFloorGrid}
                  onCheckedChange={(v) => setTrackingControl('showFloorGrid', v)}
                />
              </div>
            </div>

            {/* 33 Landmark List */}
            {mode === 'preview' && <>
            <div className="text-[11px] font-semibold text-[var(--mf-text-muted)]">
              33 Landmarks
            </div>
            <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto pr-1">
              {MEDIAPIPE_LANDMARKS.map((def) => {
                const lm = activeLandmarks.find((item) => item.id === def.id);
                const selected = def.id === selectedJointId;
                return (
                  <button
                    key={def.id}
                    type="button"
                    onClick={() => setSelectedJointId(def.id)}
                    className={`flex items-center justify-between rounded px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#FF642E] text-white'
                        : 'text-[var(--mf-text-muted)] hover:bg-[var(--mf-surface-elevated)] hover:text-[var(--mf-text)]'
                    }`}
                  >
                    <span className="truncate font-mono-tabular">
                      {String(def.id).padStart(2, '0')} · {def.name}
                    </span>
                    <span className="font-mono-tabular text-[10px] opacity-85">
                      {lm ? `${(lm.confidence * 100).toFixed(0)}%` : '--'}
                    </span>
                  </button>
                );
              })}
            </div>
            </>}
          </div>
        </aside>
      </div>

      {mode === 'preview' && <TimelinePanel compact showTracks={false} sourceLabel={sourceLabel} />}
    </div>
  );
};
