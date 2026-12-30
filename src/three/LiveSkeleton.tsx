import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { HAND_LANDMARK_NAMES, MEDIAPIPE_LANDMARKS } from '@/src/data/skeletonTopology';
import { liveFrames } from '@/src/services/liveCapture';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { namespaces } from '@/src/types/tracking';
import type { Endpoint, LivePose, Namespace, PoseView } from '@/src/types/tracking';
import type { Vec3Tuple } from '@/src/types/motion';

const colors = { body: '#58dce5', left: '#b9f568', right: '#ff642e' };
const palm = [[5, 9], [9, 13], [13, 17]] as const;
const viewOffset = 1;

function Layer({ space, raw, ghost = false }: { space: Namespace; raw: boolean; ghost?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const lines = useRef<THREE.BufferGeometry>(null);
  const previous = useRef<{ pose: LivePose | null; visible: boolean; raw: boolean; showBones: boolean; dots: boolean }>(null);
  const ids = useMemo(() => new Uint8Array(33), []);
  const positions = useMemo(() => new Float32Array(132 * 6), []);
  const points = useMemo(() => new Map<Endpoint, Vec3Tuple>(), []);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const bounds = useMemo(() => new THREE.Box3(), []);
  const point = useMemo(() => new THREE.Vector3(), []);
  const radius = space === 'body' ? .014 : .006;
  const color = ghost ? '#b6a9ef' : colors[space];

  useFrame(() => {
    if (!lines.current) return;
    const { showSkeleton: showBones, showJoints: dots, bodyTracking, showLiveHands } = useStudioStore.getState();
    const pose = liveFrames.pose;
    const visible = space === 'body' ? bodyTracking : showLiveHands;
    const last = previous.current;
    if (last?.pose === pose && last.visible === visible && last.raw === raw && last.showBones === showBones && last.dots === dots) return;
    previous.current = { pose, visible, raw, showBones, dots };
    const tick = performance.now();
    points.clear();
    bounds.makeEmpty();
    const instances = mesh.current;
    let count = 0;
    const hand = space !== 'body' ? pose?.hands[space] : null;
    const data = space === 'body' ? pose?.body : hand?.landmarks;
    for (const joint of visible ? data ?? [] : []) {
      const pos = raw ? joint.canonical : pose?.smoothing.enabled ? joint.stabilized : joint.canonical;
      if (!joint.valid || !pos) continue;
      points.set(joint.id, pos);
      if (!dots || !instances) continue;
      ids[count] = joint.id;
      instances.setMatrixAt(count++, matrix.makeTranslation(...pos));
      bounds.expandByPoint(point.set(...pos));
    }
    if (instances) {
      instances.count = count;
      if (count) {
        instances.instanceMatrix.clearUpdateRanges();
        instances.instanceMatrix.addUpdateRange(0, count * 16);
        instances.instanceMatrix.needsUpdate = true;
        const sphere = instances.boundingSphere ??= new THREE.Sphere();
        bounds.getBoundingSphere(sphere);
        sphere.radius += radius;
      }
    }
    if (space === 'body') {
      for (const [key, a, b] of [['hips', 23, 24], ['shoulders', 11, 12]] as const) {
        const p = points.get(a);
        const q = points.get(b);
        if (p && q) points.set(key, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]);
      }
    }
    let offset = 0;
    const segment = (a: Endpoint, b: Endpoint) => {
      const p = points.get(a);
      const q = points.get(b);
      if (!p || !q) return;
      positions.set(p, offset);
      positions.set(q, offset + 3);
      offset += 6;
    };
    if (showBones && visible) {
      for (const bone of (space === 'body' ? pose?.bones : hand?.bones) ?? []) segment(bone.parent, bone.child);
      if (hand) for (const [a, b] of palm) segment(a, b);
    }
    lines.current.setDrawRange(0, offset / 3);
    if (offset) {
      const buffer = lines.current.getAttribute('position') as THREE.BufferAttribute;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, offset);
      buffer.needsUpdate = true;
    }
    if (space === 'body' && !ghost) liveFrames.updateMs = performance.now() - tick;
  });

  return (
    <>
      {!ghost && <instancedMesh ref={mesh} args={[undefined, undefined, 33]} count={0} frustumCulled={false}
        onClick={(event) => {
          if (event.instanceId === undefined) return;
          event.stopPropagation();
          const studio = useStudioStore.getState();
          studio.setTrackingControl('liveNamespace', space);
          studio.setSelectedJointId(ids[event.instanceId]);
        }}>
        <sphereGeometry args={[radius, 8, 6]} />
        <meshBasicMaterial color={color} />
      </instancedMesh>}
      <lineSegments frustumCulled={false}>
        <bufferGeometry ref={lines} drawRange={{ start: 0, count: 0 }}>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} usage={THREE.DynamicDrawUsage} />
        </bufferGeometry>
        <lineBasicMaterial color={color} transparent={ghost} opacity={ghost ? .55 : 1} depthWrite={!ghost} />
      </lineSegments>
    </>
  );
}

export function LiveSkeleton({ view }: { view: PoseView }) {
  const labels = useStudioStore((s) => s.showJointLabels);
  const invalidate = useThree((s) => s.invalidate);
  const timer = useRef({ elapsed: 0, frames: 0 });
  useFrame((_state, delta) => {
    liveFrames.renderedAt = performance.now();
    const t = timer.current;
    t.elapsed += delta;
    t.frames++;
    if (t.elapsed >= 1) {
      liveFrames.renderFps = t.frames / t.elapsed;
      t.elapsed = t.frames = 0;
    }
  });
  useEffect(() => {
    liveFrames.renderListeners.add(invalidate);
    invalidate();
    return () => {
      liveFrames.renderListeners.delete(invalidate);
      liveFrames.renderFps = liveFrames.updateMs = null;
      liveFrames.renderedAt = 0;
    };
  }, [invalidate]);
  return (
    <group position={[0, viewOffset, 0]}>
      {namespaces.map((space) => <Layer key={space} space={space} raw={view === 'raw'} />)}
      {view === 'overlay' && namespaces.map((space) => <Layer key={`raw-${space}`} space={space} raw ghost />)}
      {labels && <SelectedLabel raw={view === 'raw'} />}
    </group>
  );
}

function SelectedLabel({ raw }: { raw: boolean }) {
  const id = useStudioStore((s) => s.selectedJointId);
  const space = useStudioStore((s) => s.liveNamespace);
  const marker = useRef<THREE.Group>(null);
  const text = useRef<HTMLSpanElement>(null);
  const name = id === null ? null : space === 'body' ? MEDIAPIPE_LANDMARKS[id]?.name : HAND_LANDMARK_NAMES[id];
  useFrame(() => {
    const pose = liveFrames.pose;
    const state = useStudioStore.getState();
    const points = space === 'body' ? state.bodyTracking && pose?.body : state.showLiveHands && pose?.hands[space]?.landmarks;
    const joint = points ? points.find((p) => p.id === id) : undefined;
    const pos = joint?.valid && (raw || !pose?.smoothing.enabled ? joint.canonical : joint.stabilized);
    if (text.current) text.current.hidden = !pos;
    if (pos) marker.current?.position.set(pos[0], pos[1] + .055, pos[2]);
  });
  return <group ref={marker}><Html center style={{ pointerEvents: 'none' }}>
    <span ref={text} className="whitespace-nowrap rounded border border-[var(--mf-border)] bg-[var(--mf-surface)] px-1.5 py-1 text-[10px]">{name?.replaceAll('_', ' ')}</span>
  </Html></group>;
}
