import { useEffect, useState } from 'react';
import { Box3, Mesh, SkinnedMesh, Texture, Vector3 } from 'three';
import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Button } from '@/src/components/ui/button';
import { HUMANOID_BONE_HIERARCHY } from '@/src/data/skeletonTopology';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { liveFrames } from '@/src/services/liveCapture';
import { AvatarMotion } from '@/src/three/AvatarMotion';
import { AVATAR_BODY_MAP, AVATAR_FINGER_MAP, inspectAvatarRig } from '@/src/three/avatarRig';
import { AVATAR_STABILIZATION } from '@/src/three/avatarStabilization';
import { BodyRetargeter, calibratePerformer, MAX_POSE_AGE_MS } from '@/src/three/bodyRetarget';
import type { PerformerReference } from '@/src/three/bodyRetarget';
import { StudioCanvas } from '@/src/three/StudioCanvas';
import type { Vec3Tuple } from '@/src/types/motion';

const asset = `${import.meta.env.BASE_URL}src/assets/avatars/superhero-male.glb`;
const cameraViews = ['perspective', 'front', 'side', 'rear'] as const;

function disposeAvatar(scene: Object3D) {
  const resources = new Set<{ dispose(): void }>();
  const images = new Set<ImageBitmap>();
  scene.traverse((node) => {
    if (node instanceof SkinnedMesh) resources.add(node.skeleton);
    if (!(node instanceof Mesh)) return;
    resources.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      resources.add(material);
      for (const map of Object.values(material)) {
        if (!(map instanceof Texture)) continue;
        resources.add(map);
        if (typeof ImageBitmap !== 'undefined' && map.image instanceof ImageBitmap) images.add(map.image);
      }
    }
  });
  resources.forEach((resource) => resource.dispose());
  images.forEach((image) => image.close());
}

interface LoadedAvatar {
  scene: Object3D;
  rig: ReturnType<typeof inspectAvatarRig>;
  driver: BodyRetargeter | null;
  scale: number;
  offset: Vec3Tuple;
}

export function AvatarFoundation() {
  const setAvatarMode = useStudioStore((s) => s.setAvatarMode);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);
  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);
  const resetCamera = useStudioStore((s) => s.triggerCameraReset);
  const liveSessionId = useStudioStore((s) => s.mode === 'live' && s.liveCaptureActive ? s.liveSessionId : null);
  const theme = useSettingsStore((s) => s.theme);
  const [avatar, setAvatar] = useState<LoadedAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debug, setDebug] = useState(false);
  const [selected, setSelected] = useState('hips');
  const [handsEnabled, setHandsEnabled] = useState(true);
  const [stabilization, setStabilization] = useState(AVATAR_STABILIZATION);
  const [reference, setReference] = useState<PerformerReference | null>(null);
  const [retargeting, setRetargeting] = useState(false);
  const [calibrationError, setCalibrationError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let scene: Object3D | undefined;
    async function load() {
      try {
        const response = await fetch(asset, { signal: controller.signal });
        if (!response.ok) throw new Error(`Load failed (${response.status})`);
        const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
        if (controller.signal.aborted) {
          disposeAvatar(gltf.scene);
          return;
        }
        scene = gltf.scene;
        const rig = inspectAvatarRig(scene);
        const bounds = new Box3().setFromObject(scene, true);
        const height = bounds.max.y - bounds.min.y;
        if (!Number.isFinite(height) || height <= 0) throw new Error('The avatar has invalid bounds.');
        const center = bounds.getCenter(new Vector3());
        const scale = 1.8 / height;
        const driver = rig.issues.length ? null : new BodyRetargeter(scene, rig);
        setAvatar({ scene, rig, driver, scale, offset: [-center.x * scale, -bounds.min.y * scale, -center.z * scale] });
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The bundled rig could not be loaded.');
      }
    }
    void load();
    return () => {
      controller.abort();
      if (scene) disposeAvatar(scene);
    };
  }, []);

  const rig = avatar?.rig;
  const bodyRole = HUMANOID_BONE_HIERARCHY.find(({ name }) => name === selected)?.name;
  const bodyBone = bodyRole ? rig?.bones.get(bodyRole) : null;
  const finger = rig?.fingers.get(selected);
  const fingerRole = AVATAR_FINGER_MAP.find(({ node }) => node === selected);
  const selectedNode = bodyRole ? rig?.mappedNodes.get(bodyRole) : finger?.bone;
  const source = bodyRole ? AVATAR_BODY_MAP[bodyRole].anchor : null;
  const calibrated = reference?.session === liveSessionId ? reference : null;
  const driving = retargeting && calibrated !== null;
  const calibrate = () => {
    const pose = liveFrames.pose;
    const next = pose && pose.session_id === liveSessionId && performance.now() - liveFrames.receivedAt < MAX_POSE_AGE_MS
      ? calibratePerformer(pose) : null;
    setCalibrationError(!next);
    if (next) {
      setReference(next);
      setRetargeting(false);
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto sm:flex-row">
      <aside className="max-h-60 shrink-0 overflow-auto border-b border-[var(--mf-border)] bg-[var(--mf-surface)] p-3 sm:max-h-none sm:w-72 sm:border-b-0 sm:border-r">
        <h2 className="font-display text-sm font-semibold">Humanoid Rig</h2>
        <p className="mt-1 text-xs text-[var(--mf-text-muted)]">Quaternius Superhero Male · CC0 1.0</p>
        {rig && (
          <>
            <p role="status" className="my-3 text-xs">
              {rig.bones.size}/{HUMANOID_BONE_HIERARCHY.length} body roles · {rig.fingers.size}/{AVATAR_FINGER_MAP.length} finger bones
              <span className="block text-[var(--mf-text-muted)]">{rig.reference && !rig.issues.length ? 'Rest reference ready' : 'Rig compatibility check failed'}</span>
            </p>
            <div className="mb-3 space-y-2 border-b border-[var(--mf-border)] pb-3">
              <p role="status" className="text-xs text-[var(--mf-text-muted)]">
                {!liveSessionId ? 'Start Live Capture to retarget.'
                  : calibrated ? 'Performer calibrated for this session.'
                    : 'Face the camera. Stand upright with arms at your sides and your whole body visible.'}
              </p>
              {handsEnabled && liveSessionId && <p className="text-xs text-[var(--mf-text-muted)]">
                {calibrated ? `Hands calibrated · Left ${calibrated.hands.left ? 'ready' : 'unavailable'} · Right ${calibrated.hands.right ? 'ready' : 'unavailable'}`
                  : 'Keep both hands open and fingers visible during calibration.'}
                {calibrated && (!calibrated.hands.left || !calibrated.hands.right) && ' Show open palms and recalibrate to add a missing hand.'}
              </p>}
              {calibrationError && liveSessionId && <p role="alert" className="text-xs text-[#d85a40]">
                Calibration needs a clear neutral pose. Check that your shoulders, arms, hips and legs are visible.
              </p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={!liveSessionId || !avatar?.driver} onClick={calibrate}>Calibrate</Button>
                <Button size="sm" disabled={!calibrated || !avatar?.driver} onClick={() => setRetargeting(!driving)}>
                  {driving ? 'Stop Retargeting' : 'Start Retargeting'}
                </Button>
                <Button size="sm" variant="secondary" disabled={!driving} onClick={() => setRetargeting(false)}>Reset Pose</Button>
                <Button size="sm" variant={handsEnabled ? 'primary' : 'secondary'} aria-pressed={handsEnabled} disabled={!rig.fingers.size}
                  onClick={() => setHandsEnabled(!handsEnabled)}>Hand Retargeting</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {([['ik', 'Limb IK'], ['rootMotion', 'Root Motion'], ['footLocking', 'Foot Locking']] as const).map(([key, label]) => (
                  <Button key={key} size="sm" variant={stabilization[key] ? 'primary' : 'secondary'}
                    aria-pressed={stabilization[key]} disabled={key === 'footLocking' && !stabilization.ik}
                    onClick={() => setStabilization({ ...stabilization, [key]: !stabilization[key] })}>{label}</Button>
                ))}
              </div>
              {calibrated && !calibrated.motion.hip && (stabilization.rootMotion || stabilization.footLocking) &&
                <p className="text-xs text-[var(--mf-text-muted)]">Recalibrate with both hips and shoulders visible in the camera frame for root motion and foot locking.</p>}
            </div>
            {rig.issues.length > 0 && <ul className="my-2 text-xs text-[#d85a40]" aria-label="Rig compatibility issues">
              {rig.issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>}
            {rig.fingerIssues.length > 0 && <p className="my-2 text-xs text-[#d85a40]">Unavailable fingers · {rig.fingerIssues.join(', ')}</p>}
            <label className="block text-xs" htmlFor="avatar-rig-bone">Mapped bone</label>
            <select id="avatar-rig-bone" className="mt-1 w-full rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] p-1.5 text-xs"
              value={selected} onChange={(event) => setSelected(event.target.value)}>
              <optgroup label="Body">{HUMANOID_BONE_HIERARCHY.map(({ label, name }) =>
                <option key={name} value={name}>{label}{rig.bones.has(name) ? '' : ' (unavailable)'}</option>)}</optgroup>
              <optgroup label="Fingers">{AVATAR_FINGER_MAP.map(({ label, node }) =>
                <option key={node} value={node}>{label}{rig.fingers.has(node) ? '' : ' (unavailable)'}</option>)}</optgroup>
            </select>
            <dl className="mt-3 space-y-2 text-xs">
              <div><dt className="text-[var(--mf-text-muted)]">Rig bone</dt><dd>{selectedNode?.name ?? 'Unavailable'}</dd></div>
              <div><dt className="text-[var(--mf-text-muted)]">Parent node</dt><dd>{selectedNode?.parent?.name ?? 'Unavailable'}</dd></div>
              <div><dt className="text-[var(--mf-text-muted)]">Landmark anchor</dt><dd>{fingerRole
                ? `${fingerRole.side} hand IDs ${fingerRole.from} → ${fingerRole.to}`
                : source && 'torso' in source
                ? `Hip to shoulder midpoint · ${Math.round(source.torso * 100)}%`
                : source && `Body ID${source.length === 1 ? '' : 's'} ${source.join(' / ')}`}</dd></div>
              <div><dt className="text-[var(--mf-text-muted)]">Local rest rotation (xyzw)</dt>
                <dd className="font-mono">{(bodyBone?.localRotation ?? finger?.localRotation)?.map((n) => n.toFixed(3)).join(' / ') ?? 'Unavailable'}</dd>
              </div>
            </dl>
          </>
        )}
      </aside>
      <section className="relative flex min-h-80 min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] p-2">
          <h2 className="mr-auto font-display text-xs font-semibold">Avatar Mode · {driving ? 'Live Retargeting' : 'Rest Pose'}</h2>
          <select aria-label="Avatar camera view" className="rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] p-1.5 text-xs"
            value={cameraPreset} onChange={(event) => setCameraPreset(event.target.value as typeof cameraPreset)}>
            {cameraViews.map((view) => <option key={view} value={view}>{view}</option>)}
          </select>
          <Button size="sm" variant="secondary" onClick={resetCamera}>Reset Camera</Button>
          <Button size="sm" variant={debug ? 'primary' : 'secondary'} aria-pressed={debug} disabled={!rig?.links.length}
            onClick={() => setDebug(!debug)}>Rig Overlay</Button>
          <Button size="sm" variant="secondary" onClick={() => setAvatarMode(false)}>Exit Avatar Mode</Button>
        </div>
        <div className="relative flex-1">
          <StudioCanvas cameraPreset={cameraPreset} cameraResetNonce={cameraResetNonce} showFloorGrid onDemand>
            {avatar && (
              <group position={avatar.offset} scale={avatar.scale}>
                <AvatarMotion scene={avatar.scene} rig={avatar.rig} driver={avatar.driver}
                  reference={driving ? calibrated : null} selected={selectedNode ?? null} debug={debug}
                  fingerSelected={!!finger} handsEnabled={handsEnabled} stabilization={stabilization}
                  overlayColor={theme === 'dark' ? '#B9F568' : '#4D8B16'} />
              </group>
            )}
          </StudioCanvas>
          {!avatar && <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-xs" role={error ? 'alert' : 'status'}>
            {error ? `Avatar unavailable · ${error}` : 'Loading humanoid rig…'}
          </p>}
        </div>
      </section>
    </div>
  );
}
