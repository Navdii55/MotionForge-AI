import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, DynamicDrawUsage, Vector3 } from 'three';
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
  const links = useMemo(() => new BufferAttribute(rig.links.slice(), 3).setUsage(DynamicDrawUsage), [rig]);

  useEffect(() => {
    driver?.reset();
    invalidate();
    if (!driver || !reference) return;
    let expiry: ReturnType<typeof setTimeout>;
    const onPose = () => {
      clearTimeout(expiry);
      invalidate();
      if (liveFrames.pose) expiry = setTimeout(() => invalidate(), MAX_POSE_AGE_MS + 1);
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
    let index = 0;
    for (const [parent, child] of rig.edges) {
      scene.parent.worldToLocal(parent.getWorldPosition(vertex));
      links.setXYZ(index++, vertex.x, vertex.y, vertex.z);
      scene.parent.worldToLocal(child.getWorldPosition(vertex));
      links.setXYZ(index++, vertex.x, vertex.y, vertex.z);
    }
    links.needsUpdate = true;
    if (marker.current && selected) scene.parent.worldToLocal(selected.getWorldPosition(marker.current.position));
  });

  return (
    <>
      <primitive object={scene} dispose={null} />
      {debug && (
        <lineSegments renderOrder={2} frustumCulled={false}>
          <bufferGeometry><primitive object={links} attach="attributes-position" /></bufferGeometry>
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
