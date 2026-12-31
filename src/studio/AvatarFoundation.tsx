import { useEffect, useRef, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import { HUMANOID_BONE_HIERARCHY } from '@/src/data/skeletonTopology';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { liveFrames } from '@/src/services/liveCapture';
import { AvatarMotion } from '@/src/three/AvatarMotion';
import { AVATAR_BODY_MAP, AVATAR_FINGER_MAP, REQUIRED_BODY_ROLES } from '@/src/three/avatarRig';
import type { AvatarAssignments } from '@/src/three/avatarRig';
import { loadAvatar, MAX_AVATAR_BYTES, prepareAvatar } from '@/src/three/avatarImport';
import type { AvatarAsset } from '@/src/three/avatarImport';
import { AVATAR_STABILIZATION } from '@/src/three/avatarStabilization';
import { calibratePerformer, MAX_POSE_AGE_MS } from '@/src/three/bodyRetarget';
import type { PerformerReference } from '@/src/three/bodyRetarget';
import { StudioCanvas } from '@/src/three/StudioCanvas';

const asset = `${import.meta.env.BASE_URL}src/assets/avatars/superhero-male.glb`;
const cameraViews = ['perspective', 'front', 'side', 'rear'] as const;

type LoadedAvatar = ReturnType<typeof prepareAvatar> & { model: AvatarAsset; name: string; custom: boolean };

export function AvatarFoundation({ initialFile, onFileConsumed }: { initialFile?: File; onFileConsumed?: () => void }) {
  const setAvatarMode = useStudioStore((s) => s.setAvatarMode);
  const cameraPreset = useStudioStore((s) => s.cameraPreset);
  const cameraResetNonce = useStudioStore((s) => s.cameraResetNonce);
  const setCameraPreset = useStudioStore((s) => s.setCameraPreset);
  const resetCamera = useStudioStore((s) => s.triggerCameraReset);
  const liveSessionId = useStudioStore((s) => s.mode === 'live' && s.liveCaptureActive ? s.liveSessionId : null);
  const theme = useSettingsStore((s) => s.theme);
  const [avatar, setAvatar] = useState<LoadedAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [assignments, setAssignments] = useState<AvatarAssignments>({});
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [debug, setDebug] = useState(false);
  const [selected, setSelected] = useState('hips');
  const [handsEnabled, setHandsEnabled] = useState(true);
  const [stabilization, setStabilization] = useState(AVATAR_STABILIZATION);
  const [reference, setReference] = useState<PerformerReference | null>(null);
  const [retargeting, setRetargeting] = useState(false);
  const [calibrationError, setCalibrationError] = useState(false);

  const clearCalibration = () => {
    setRetargeting(false);
    setReference(null);
    setCalibrationError(false);
  };

  const load = async (file?: File) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    let model: AvatarAsset | undefined;
    try {
      if (file && file.size > MAX_AVATAR_BYTES) throw new Error('Avatar files are limited to 32 MiB.');
      const response = file ?? await fetch(asset, { signal: controller.signal });
      if (response instanceof Response && !response.ok) throw new Error(`Default avatar could not load (${response.status}).`);
      model = await loadAvatar(await response.arrayBuffer(), file?.name ?? 'superhero-male.glb');
      if (controller.signal.aborted) return;
      const prepared = prepareAvatar(model, !!file);
      clearCalibration();
      setAssignments({});
      setSelected('hips');
      setAvatar({ ...prepared, model, name: file?.name ?? 'Quaternius Superhero Male · CC0 1.0', custom: !!file });
      model = undefined;
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The avatar could not be loaded.');
    } finally {
      model?.dispose();
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  };

  useEffect(() => {
    void load(initialFile);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, []);
  useEffect(() => { if (initialFile) onFileConsumed?.(); }, [initialFile, onFileConsumed]);
  const model = avatar?.model;
  useEffect(() => () => model?.dispose(), [model]);

  const rig = avatar?.rig;
  const bodyRole = HUMANOID_BONE_HIERARCHY.find(({ name }) => name === selected)?.name;
  const bodyBone = bodyRole ? rig?.bones.get(bodyRole) : null;
  const finger = rig?.fingers.get(selected);
  const fingerRole = AVATAR_FINGER_MAP.find(({ node }) => node === selected);
  const selectedNode = bodyRole ? rig?.mappedNodes.get(bodyRole) : finger?.bone;
  const source = bodyRole ? AVATAR_BODY_MAP[bodyRole].anchor : null;
  const calibrated = reference?.session === liveSessionId ? reference : null;
  const driving = retargeting && calibrated !== null;
  const handAvailable = !!rig?.capabilities.hands;
  const options = {
    ik: stabilization.ik && !!avatar?.driver && !!rig?.capabilities.ik,
    rootMotion: stabilization.rootMotion && !!avatar?.driver && !!rig?.capabilities.rootMotion,
    footLocking: stabilization.footLocking && stabilization.ik && !!avatar?.driver && !!rig?.capabilities.footLocking,
  };
  const mapBone = (uuid: string) => {
    if (!avatar || !rig) return;
    const changes = { ...assignments, [selected]: uuid || null };
    avatar.driver?.reset();
    try {
      const next = prepareAvatar(avatar.model, true, changes);
      setError(null);
      setAssignments(changes);
      clearCalibration();
      setAvatar({ ...avatar, ...next });
    } catch (cause) {
      avatar.scene.add(avatar.model.scene);
      setError(cause instanceof Error ? cause.message : 'The mapping could not be applied.');
    }
  };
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
    <div className="flex h-full min-h-0 flex-col overflow-auto sm:flex-row"
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDrop={(event) => {
        event.preventDefault();
        if (event.dataTransfer.files.length === 1) void load(event.dataTransfer.files[0]);
        else if (event.dataTransfer.files.length > 1) setError('Drop one avatar file at a time.');
      }}>
      <aside className="max-h-60 shrink-0 overflow-auto border-b border-[var(--mf-border)] bg-[var(--mf-surface)] p-3 sm:max-h-none sm:w-72 sm:border-b-0 sm:border-r">
        <h2 className="font-display text-sm font-semibold">Humanoid Rig</h2>
        <p className="mt-1 break-all text-xs text-[var(--mf-text-muted)]">{avatar?.name}</p>
        <input ref={input} type="file" accept=".glb,.gltf" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void load(file);
        }} />
        <div className="my-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>Import Avatar</Button>
          {(avatar?.custom || (!avatar && error)) && <Button size="sm" variant="secondary" disabled={busy}
            onClick={() => void load()}>Reset to Default Avatar</Button>}
        </div>
        {busy && <p role="status" className="text-xs text-[var(--mf-text-muted)]">Loading avatar…</p>}
        {avatar && error && <p role="alert" className="text-xs text-[#d85a40]">{error}</p>}
        {rig && (
          <>
            <p role="status" className="my-3 text-xs">
              {rig.bones.size}/{HUMANOID_BONE_HIERARCHY.length} body roles · {rig.fingers.size}/{AVATAR_FINGER_MAP.length} finger bones
              <span className="block text-[var(--mf-text-muted)]">{rig.capabilities.body ? 'Rest reference ready'
                : `Complete required mapping · ${rig.requiredMissing.length} required roles missing`}</span>
            </p>
            <div className="mb-3 space-y-2 border-b border-[var(--mf-border)] pb-3">
              <p role="status" className="text-xs text-[var(--mf-text-muted)]">
                {!liveSessionId ? 'Start Live Capture to retarget.'
                  : calibrated ? 'Performer calibrated for this session.'
                    : 'Face the camera. Stand upright with arms at your sides and your whole body visible.'}
              </p>
              {handsEnabled && handAvailable && liveSessionId && <p className="text-xs text-[var(--mf-text-muted)]">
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
                <Button size="sm" variant={handsEnabled && handAvailable ? 'primary' : 'secondary'} aria-pressed={handsEnabled && handAvailable} disabled={!handAvailable}
                  onClick={() => setHandsEnabled(!handsEnabled)}>Hand Retargeting</Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {([['ik', 'Limb IK'], ['rootMotion', 'Root Motion'], ['footLocking', 'Foot Locking']] as const).map(([key, label]) => (
                  <Button key={key} size="sm" variant={stabilization[key] ? 'primary' : 'secondary'}
                    aria-pressed={options[key]} disabled={!avatar.driver || !rig.capabilities[key] || (key === 'footLocking' && !options.ik)}
                    onClick={() => setStabilization({ ...stabilization, [key]: !stabilization[key] })}>{label}</Button>
                ))}
              </div>
              {calibrated && !calibrated.motion.hip && (stabilization.rootMotion || stabilization.footLocking) &&
                <p className="text-xs text-[var(--mf-text-muted)]">Recalibrate with both hips and shoulders visible in the camera frame for root motion and foot locking.</p>}
            </div>
            {rig.issues.length > 0 && <ul className="my-2 text-xs text-[#d85a40]" aria-label="Rig compatibility issues">
              {rig.issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>}
            <label className="block text-xs" htmlFor="avatar-rig-bone">Mapped bone</label>
            <select id="avatar-rig-bone" className="mt-1 w-full rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] p-1.5 text-xs"
              value={selected} onChange={(event) => setSelected(event.target.value)}>
              <optgroup label="Body">{HUMANOID_BONE_HIERARCHY.map(({ label, name }) =>
                <option key={name} value={name}>{label}{avatar.custom ? REQUIRED_BODY_ROLES.includes(name) ? ' · required' : ' · optional' : ''}
                  {rig.bones.has(name) ? '' : ' (unavailable)'}</option>)}</optgroup>
              <optgroup label="Fingers">{AVATAR_FINGER_MAP.map(({ label, node }) =>
                <option key={node} value={node}>{label}{rig.fingers.has(node) ? '' : ' (unavailable)'}</option>)}</optgroup>
            </select>
            {avatar.custom && <>
              <label className="mt-2 block text-xs" htmlFor="avatar-bone-assignment">Assign skin bone</label>
              <select id="avatar-bone-assignment" value={selected in assignments ? assignments[selected] ?? '' : rig.assigned.get(selected)?.uuid ?? ''}
                onChange={(event) => mapBone(event.target.value)}
                className="mt-1 w-full rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] p-1.5 text-xs">
                <option value="">Unmapped</option>
                {rig.choices.map((joint, index) => {
                  const taken = [...rig.assigned].some(([role, bone]) => role !== selected && bone === joint);
                  return <option key={joint.uuid} value={joint.uuid} disabled={taken}>
                    {joint.name || `Bone ${index + 1}`}{joint.parent?.name ? ` · ${joint.parent.name}` : ''}
                  </option>;
                })}
              </select>
            </>}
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
                <AvatarMotion key={avatar.scene.uuid} scene={avatar.scene} rig={avatar.rig} driver={avatar.driver}
                  reference={driving ? calibrated : null} selected={selectedNode ?? null} debug={debug}
                  fingerSelected={!!finger} handsEnabled={handsEnabled && handAvailable} stabilization={options}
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
