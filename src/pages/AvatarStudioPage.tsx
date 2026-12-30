import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Crosshair, RotateCcw, Upload, UserCheck } from 'lucide-react';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AVATAR_PRESETS } from '@/src/data/avatars';
import { HUMANOID_BONE_HIERARCHY } from '@/src/data/skeletonTopology';
import { useActiveFrame } from '@/src/hooks/useActiveFrame';
import { hasLiveCapability, useStudioStore } from '@/src/stores/useStudioStore';
import { ArticulatedAvatar, inspectGlbCompatibility } from '@/src/three/ArticulatedAvatar';
import { SkeletonVisualizer } from '@/src/three/SkeletonVisualizer';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Slider } from '@/src/components/ui/slider';
import { Switch } from '@/src/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';
import { AvatarFoundation } from '@/src/studio/AvatarFoundation';

const MATERIAL_SWATCHES = [
  { label: 'Graphite', hex: '#3A3A3D' },
  { label: 'Titanium', hex: '#8B8D91' },
  { label: 'Studio Clay', hex: '#CFCBC2' },
  { label: 'Carbon Black', hex: '#1F1F22' },
  { label: 'Signal Orange', hex: '#D95326' },
];

export const AvatarStudioPage: React.FC = () => {
  const avatarMode = useStudioStore((s) => s.avatarMode);
  return avatarMode ? <AvatarFoundation /> : <PreviewAvatarStudio />;
};

const PreviewAvatarStudio: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const calibrationAvailable = useStudioStore((s) => hasLiveCapability(s, 'calibration'));
  const liveCaptureActive = useStudioStore((s) => s.liveCaptureActive);
  const selectedAvatarId = useStudioStore((s) => s.selectedAvatarId);
  const avatarScale = useStudioStore((s) => s.avatarScale);
  const avatarPrimaryColor = useStudioStore((s) => s.avatarPrimaryColor);
  const studioLightIntensity = useStudioStore((s) => s.studioLightIntensity);
  const restPoseMode = useStudioStore((s) => s.restPoseMode);
  const showRestPoseOverride = useStudioStore((s) => s.showRestPoseOverride);
  const wireframe = useStudioStore((s) => s.wireframe);
  const showJoints = useStudioStore((s) => s.showJoints);
  const handTracking = useStudioStore((s) => s.handTracking);
  const faceTracking = useStudioStore((s) => s.faceTracking);
  const motionSmoothing = useStudioStore((s) => s.motionSmoothing);
  const customGlb = useStudioStore((s) => s.customGlb);
  const boneMapping = useStudioStore((s) => s.boneMapping);

  const setAvatarConfig = useStudioStore((s) => s.setAvatarConfig);
  const setTrackingControl = useStudioStore((s) => s.setTrackingControl);
  const setCustomGlb = useStudioStore((s) => s.setCustomGlb);
  const setBoneMapEntry = useStudioStore((s) => s.setBoneMapEntry);
  const calibrateSession = useStudioStore((s) => s.calibrateSession);
  const clearCalibration = useStudioStore((s) => s.clearCalibration);
  const isCalibrated = useStudioStore((s) => s.isCalibrated);
  const triggerCameraReset = useStudioStore((s) => s.triggerCameraReset);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);

  const { frame } = useActiveFrame();
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const [glbError, setGlbError] = useState<string | null>(null);
  const [calibMsg, setCalibMsg] = useState<string | null>(null);

  const calibrateDisabled =
    mode === 'live'
      ? !calibrationAvailable || !liveCaptureActive
      : !frame;

  const handleGlbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setGlbError(null);

    try {
      const buffer = await file.arrayBuffer();
      const loader = new GLTFLoader();
      loader.parse(
        buffer,
        '',
        (gltf) => {
          const inspection = inspectGlbCompatibility(gltf.scene);
          const url = URL.createObjectURL(file);
          setCustomGlb({
            id: `glb_${Date.now()}`,
            name: file.name,
            objectUrl: url,
            bonesFound: inspection.bonesFound,
            hasSkinnedMesh: inspection.hasSkinnedMesh,
            isCompatibleRig: inspection.isCompatibleRig,
            compatibilityNote: inspection.compatibilityNote,
            mappedBones: inspection.mappedBones,
          });
          if (inspection.isCompatibleRig) {
            setAvatarConfig('selectedAvatarId', 'custom-glb');
          }
        },
        (err) => {
          setGlbError(err instanceof Error ? err.message : 'Failed to parse GLB/GLTF file.');
        }
      );
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Unable to read GLB file.');
    }
  };

  const handleCalibrate = async () => {
    const res = await calibrateSession(frame);
    setCalibMsg(res.message);
    window.setTimeout(() => setCalibMsg(null), 3500);
  };

  const activePreset = AVATAR_PRESETS.find((p) => p.id === selectedAvatarId);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      {/* Left Library & Bone Hierarchy Panel */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-[var(--mf-border)] bg-[var(--mf-surface)] overflow-hidden">
        <Tabs defaultValue="library" className="flex h-full flex-col">
          <div className="border-b border-[var(--mf-border)] p-2.5">
            <TabsList className="w-full grid grid-cols-2">
              <TabsTrigger value="library">Avatar Library</TabsTrigger>
              <TabsTrigger value="bones">Bone Mapping</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="library" className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              {AVATAR_PRESETS.map((preset) => {
                const selected = selectedAvatarId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setAvatarConfig('selectedAvatarId', preset.id);
                      setAvatarConfig('avatarPrimaryColor', null);
                    }}
                    className={`flex items-start gap-3 rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#FF642E] bg-[#FF642E]/10'
                        : 'border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] hover:border-[var(--mf-border-strong)]'
                    }`}
                  >
                    {/* Procedural SVG Character Thumbnail */}
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[var(--mf-border)]"
                      style={{ backgroundColor: preset.secondaryColor }}
                    >
                      <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
                        <circle cx="18" cy="8" r="3.5" fill={preset.primaryColor} stroke={preset.accentColor} strokeWidth="1.2" />
                        <rect x="12" y="13" width="12" height="10" rx="2" fill={preset.primaryColor} />
                        <path d="M12 14L7 22M24 14L29 22M15 23L13 33M21 23L23 33" stroke={preset.jointColor} strokeWidth="2.2" strokeLinecap="round" />
                      </svg>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-xs font-semibold text-[var(--mf-text)]">
                        {preset.name}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[var(--mf-text-subtle)]">
                        {preset.license}
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--mf-text-muted)] line-clamp-2">
                        {preset.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="h-px bg-[var(--mf-border)]" />

            {/* GLB / GLTF Importer */}
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-semibold text-[var(--mf-text-muted)]">
                Custom GLB / GLTF Model
              </div>
              <Button variant="secondary" size="sm" onClick={() => glbInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" />
                Import GLB / GLTF
              </Button>
              <input
                ref={glbInputRef}
                type="file"
                accept=".glb,.gltf"
                className="hidden"
                onChange={(e) => void handleGlbUpload(e)}
              />

              {glbError && (
                <div className="rounded border border-[#D93829] bg-[#D93829]/10 p-2 text-[11px] text-[var(--mf-text)]">
                  {glbError}
                </div>
              )}

              {customGlb && (
                <div
                  className={`rounded-md border p-2.5 text-[11px] ${
                    customGlb.isCompatibleRig
                      ? 'border-[#B9F568]/60 bg-[#B9F568]/10'
                      : 'border-[#F59E0B]/60 bg-[#F59E0B]/10'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--mf-text)]">
                    {customGlb.isCompatibleRig ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#4D8B16] dark:text-[#B9F568]" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[#F59E0B]" />
                    )}
                    <span className="truncate">{customGlb.name}</span>
                  </div>
                  <p className="mt-1 text-[var(--mf-text-muted)] leading-snug">
                    {customGlb.compatibilityNote}
                  </p>
                  {customGlb.isCompatibleRig && (
                    <Button
                      size="sm"
                      variant={selectedAvatarId === 'custom-glb' ? 'primary' : 'secondary'}
                      className="mt-2 w-full"
                      onClick={() => setAvatarConfig('selectedAvatarId', 'custom-glb')}
                    >
                      Activate Imported Rig
                    </Button>
                  )}
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="bones" className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
            <div className="text-[11px] text-[var(--mf-text-muted)] leading-snug">
              21-bone canonical humanoid hierarchy. Map custom GLB bones or inspect default rig bindings.
            </div>
            <div className="flex flex-col gap-1.5 mt-1">
              {HUMANOID_BONE_HIERARCHY.map((bone) => {
                const mapped =
                  selectedAvatarId === 'custom-glb' && customGlb
                    ? boneMapping[bone.name] ?? 'Unmapped'
                    : bone.name;
                return (
                  <div
                    key={bone.name}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--mf-text)] truncate">{bone.label}</div>
                      <div className="text-[10px] text-[var(--mf-text-subtle)]">
                        Parent: {bone.parent ?? 'none'}
                      </div>
                    </div>
                    {selectedAvatarId === 'custom-glb' && customGlb && customGlb.bonesFound.length > 0 ? (
                      <Select
                        value={boneMapping[bone.name] ?? '__unmapped__'}
                        onValueChange={(val) =>
                          setBoneMapEntry(bone.name, val === '__unmapped__' ? '' : val)
                        }
                      >
                        <SelectTrigger className="h-6 w-28 text-[10px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unmapped__">Unmapped</SelectItem>
                          {customGlb.bonesFound.map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="font-mono-tabular text-[10px] text-[var(--mf-text-muted)]">
                        {mapped}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      </aside>

      {/* Center 3D Avatar Viewport */}
      <div className="flex flex-1 min-w-0 flex-col">
        <div className="flex items-center justify-between border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#FF642E]" />
            <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
              {selectedAvatarId === 'custom-glb' && customGlb
                ? customGlb.name
                : activePreset?.name ?? 'Avatar Viewport'}
            </span>
            <span className="text-[11px] text-[var(--mf-text-muted)]">
              · {showRestPoseOverride ? `Rest Pose (${restPoseMode.toUpperCase()})` : 'Animated Retargeting'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={triggerCameraReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Camera
            </Button>
          </div>
        </div>

        <div className="relative flex-1 min-h-0">
          <StudioCanvas
            cameraPreset={cameraPreset}
            cameraResetNonce={cameraResetNonce}
            lightIntensity={studioLightIntensity}
            drivePlayback={mode === 'preview' && !showRestPoseOverride}
          >
            {mode === 'preview' && <ArticulatedAvatar
              frame={frame}
              avatarId={selectedAvatarId}
              scale={avatarScale}
              primaryColorOverride={avatarPrimaryColor}
              wireframe={wireframe}
              showHands={handTracking}
              showFace={faceTracking}
              smoothing={motionSmoothing}
              restPoseOverride={showRestPoseOverride ? restPoseMode : null}
              customGlb={customGlb}
              boneMapping={boneMapping}
            />}
            {showJoints && !showRestPoseOverride && frame && (
              <SkeletonVisualizer landmarks={frame.landmarks} showBones showJoints opacity={0.65} />
            )}
          </StudioCanvas>
          {mode === 'live' && <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-xs text-[var(--mf-text-muted)]">Live avatar retargeting is unavailable.</p>}
        </div>
      </div>

      {/* Right Material, Pose & Lighting Controls */}
      <aside className="flex w-72 shrink-0 flex-col gap-4 border-l border-[var(--mf-border)] bg-[var(--mf-surface)] p-3.5 text-xs overflow-y-auto">
        <div className="font-display text-xs font-semibold text-[var(--mf-text)]">
          Rig & Studio Controls
        </div>

        {/* Rest Pose & Calibration */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <label htmlFor="av-rest" className="text-[var(--mf-text)]">
              Inspect Rest Pose
            </label>
            <Switch
              id="av-rest"
              checked={showRestPoseOverride}
              onCheckedChange={(v) => setAvatarConfig('showRestPoseOverride', v)}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Button
              size="sm"
              variant={restPoseMode === 'a-pose' ? 'primary' : 'secondary'}
              onClick={() => {
                setAvatarConfig('restPoseMode', 'a-pose');
                setAvatarConfig('showRestPoseOverride', true);
              }}
            >
              A-Pose
            </Button>
            <Button
              size="sm"
              variant={restPoseMode === 't-pose' ? 'primary' : 'secondary'}
              onClick={() => {
                setAvatarConfig('restPoseMode', 't-pose');
                setAvatarConfig('showRestPoseOverride', true);
              }}
            >
              T-Pose
            </Button>
          </div>

          <Button
            size="sm"
            variant={isCalibrated ? 'tracking' : 'secondary'}
            disabled={calibrateDisabled}
            onClick={() => void handleCalibrate()}
          >
            <Crosshair className="h-3.5 w-3.5" />
            {isCalibrated ? 'Recalibrate Neutral Pose' : 'Calibrate Neutral Pose'}
          </Button>
          {isCalibrated && mode === 'preview' && (
            <Button size="sm" variant="ghost" onClick={clearCalibration} className="text-[11px]">
              <RotateCcw className="h-3 w-3" />
              Clear Calibration Offset
            </Button>
          )}
          {calibMsg && <p className="text-[11px] text-[var(--mf-text-muted)]">{calibMsg}</p>}
        </section>

        <div className="h-px bg-[var(--mf-border)]" />

        {/* Scale & Material */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span>Character Scale</span>
              <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                {avatarScale.toFixed(2)}x
              </span>
            </div>
            <Slider
              min={0.75}
              max={1.3}
              step={0.05}
              value={[avatarScale]}
              onValueChange={([v]) => setAvatarConfig('avatarScale', v)}
              aria-label="Character scale"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span>Primary Surface Finish</span>
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_SWATCHES.map((sw) => {
                const active = avatarPrimaryColor === sw.hex;
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    onClick={() => setAvatarConfig('avatarPrimaryColor', sw.hex)}
                    className={`h-6 w-6 rounded border cursor-pointer transition-transform hover:scale-105 ${
                      active ? 'border-[#FF642E] ring-2 ring-[#FF642E]' : 'border-[var(--mf-border-strong)]'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                    aria-label={`Set color ${sw.label}`}
                  />
                );
              })}
            </div>
          </div>
        </section>

        <div className="h-px bg-[var(--mf-border)]" />

        {/* Lighting & Overlays */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span>Studio Light Key</span>
              <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                {Math.round(studioLightIntensity * 100)}%
              </span>
            </div>
            <Slider
              min={0.4}
              max={1.8}
              step={0.1}
              value={[studioLightIntensity]}
              onValueChange={([v]) => setAvatarConfig('studioLightIntensity', v)}
              aria-label="Studio lighting intensity"
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="av-skel">Skeleton Overlay</label>
            <Switch
              id="av-skel"
              checked={showJoints}
              onCheckedChange={(v) => setTrackingControl('showJoints', v)}
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="av-wire">Wireframe Mode</label>
            <Switch
              id="av-wire"
              checked={wireframe}
              onCheckedChange={(v) => setTrackingControl('wireframe', v)}
            />
          </div>
        </section>
      </aside>
    </div>
  );
};
