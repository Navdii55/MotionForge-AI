import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Vector3 } from 'three';
import type { Mesh, Object3D } from 'three';
import { liveFrames } from '../services/liveCapture';
import { MAX_POSE_AGE_MS } from './bodyRetarget';
import type { BodyRetargeter, PerformerReference } from './bodyRetarget';
import type { inspectAvatarRig } from './avatarRig';
import type { Bone } from 'three';
import type { StabilizationOptions } from './avatarStabilization';

interface Props {
  scene: Object3D;
  rig: ReturnType<typeof inspectAvatarRig>;
  driver: BodyRetargeter | null;
  reference: PerformerReference | null;
  selected: Bone | null;
  debug: boolean;
  fingerSelected: boolean;
  handsEnabled: boolean;
  stabilization: StabilizationOptions;
  overlayColor: string;
}

export function AvatarMotion({ scene, rig, driver, reference, selected, debug, fingerSelected, handsEnabled, stabilization, overlayColor }: Props) {
  const invalidate = useThree((state) => state.invalidate);
  const marker = useRef<Mesh>(null);
  const vertex = useMemo(() => new Vector3(), []);
  const toOverlay = useMemo(() => new Matrix4(), []);
  const links = useMemo(() => new BufferAttribute(rig.links.slice(), 3).setUsage(DynamicDrawUsage), [rig]);
  const overlay = useMemo(() => new BufferGeometry().setAttribute('position', links), [links]);
  // Keep the attribute attached when Three.js releases the geometry's GPU buffer.
  useEffect(() => () => overlay.dispose(), [overlay]);

  useEffect(() => {
    driver?.reset();
    invalidate();
    if (!driver || !reference) return;
    let expiry: ReturnType<typeof setTimeout>;
    const onPose = () => {
      clearTimeout(expiry);
      invalidate();
      if (liveFrames.pose) expiry = setTimeout(() => invalidate(),
        Math.max(0, liveFrames.receivedAt + MAX_POSE_AGE_MS - performance.now()) + 1);
    };
    liveFrames.renderListeners.add(onPose);
    onPose();
    return () => {
      liveFrames.renderListeners.delete(onPose);
      clearTimeout(expiry);
    };
  }, [driver, reference, invalidate]);

  useEffect(() => invalidate(), [handsEnabled, stabilization, invalidate]);

  useFrame((_, dt) => {
    const now = performance.now();
    const pose = now - liveFrames.receivedAt < MAX_POSE_AGE_MS ? liveFrames.pose : null;
    if (reference && driver?.step(pose, reference, now, dt, handsEnabled, stabilization)) invalidate();
    if (!debug || !scene.parent) return;
    scene.updateWorldMatrix(true, true);
    toOverlay.copy(scene.parent.matrixWorld).invert();
    let index = 0;
    for (const [parent, child] of rig.edges) {
      vertex.setFromMatrixPosition(parent.matrixWorld).applyMatrix4(toOverlay);
      links.setXYZ(index++, vertex.x, vertex.y, vertex.z);
      vertex.setFromMatrixPosition(child.matrixWorld).applyMatrix4(toOverlay);
      links.setXYZ(index++, vertex.x, vertex.y, vertex.z);
    }
    links.needsUpdate = true;
    if (marker.current && selected) marker.current.position.setFromMatrixPosition(selected.matrixWorld).applyMatrix4(toOverlay);
  });

  return (
    <>
      <primitive object={scene} dispose={null} />
      {debug && (
        <lineSegments renderOrder={2} frustumCulled={false}>
          <primitive object={overlay} attach="geometry" />
          <lineBasicMaterial color={overlayColor} depthTest={false} depthWrite={false} />
        </lineSegments>
      )}
      {debug && selected && (
        <mesh ref={marker} renderOrder={3}>
          <sphereGeometry args={[fingerSelected ? .006 : .016, 8, 6]} />
          <meshBasicMaterial color="#FF642E" depthTest={false} depthWrite={false} />
        </mesh>
      )}
    </>
  );
}
