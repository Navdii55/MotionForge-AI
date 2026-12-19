import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AvatarStyleId, CustomGlbAsset, RestPoseMode } from '@/src/types/avatar';
import type { BoneName, MotionFrame, QuaternionTuple } from '@/src/types/motion';
import { AVATAR_PRESETS } from '@/src/data/avatars';
import { HUMANOID_BONE_HIERARCHY } from '@/src/data/skeletonTopology';
import { createNeutralPoseRotations } from '@/src/utils/kinematics';

interface ArticulatedAvatarProps {
  frame: MotionFrame | null;
  avatarId: AvatarStyleId;
  scale?: number;
  primaryColorOverride?: string | null;
  wireframe?: boolean;
  showSkeletonOverlay?: boolean;
  showHands?: boolean;
  showFace?: boolean;
  smoothing?: number;
  restPoseOverride?: RestPoseMode | null;
  customGlb?: CustomGlbAsset | null;
  boneMapping?: Partial<Record<BoneName, string>>;
}

const _targetQuat = new THREE.Quaternion();
const _targetPos = new THREE.Vector3();

function BoneJointNode({
  radius = 0.036,
  color,
  wireframe,
}: {
  radius?: number;
  color: string;
  wireframe: boolean;
}) {
  return (
    <mesh castShadow>
      <sphereGeometry args={[radius, 14, 14]} />
      <meshStandardMaterial color={color} metalness={0.78} roughness={0.22} wireframe={wireframe} />
    </mesh>
  );
}

function ProceduralHumanoid({
  frame,
  avatarId,
  scale = 1,
  primaryColorOverride,
  wireframe = false,
  showSkeletonOverlay = false,
  showHands = true,
  showFace = false,
  smoothing = 0.65,
  restPoseOverride = null,
}: Omit<ArticulatedAvatarProps, 'customGlb' | 'boneMapping'>) {
  const preset = useMemo(
    () => AVATAR_PRESETS.find((a) => a.id === avatarId) ?? AVATAR_PRESETS[0],
    [avatarId]
  );

  const primary = primaryColorOverride || preset.primaryColor;
  const secondary = preset.secondaryColor;
  const accent = preset.accentColor;
  const jointHex = preset.jointColor;

  // References to all 21 articulated bone groups + fingers
  const boneRefs = useRef<Partial<Record<BoneName, THREE.Group | null>>>({});
  const leftFingersRef = useRef<THREE.Group | null>(null);
  const rightFingersRef = useRef<THREE.Group | null>(null);
  const jawRef = useRef<THREE.Mesh | null>(null);

  const neutralRotations = useMemo(
    () => createNeutralPoseRotations(restPoseOverride ?? 'a-pose'),
    [restPoseOverride]
  );

  const setBoneRef = (name: BoneName) => (el: THREE.Group | null) => {
    boneRefs.current[name] = el;
  };

  useFrame((_state, delta) => {
    const dampingRate = 34 - smoothing * 22;
    const smoothFactor = 1 - Math.exp(-dampingRate * Math.min(delta, 0.05));
    const activeRotations = restPoseOverride
      ? neutralRotations
      : frame?.rotations ?? neutralRotations;
    const rootPos = restPoseOverride ? [0, 0.91, 0] : frame?.root_position ?? [0, 0.91, 0];

    const hipsGroup = boneRefs.current.hips;
    if (hipsGroup) {
      _targetPos.set(rootPos[0], rootPos[1], rootPos[2]);
      hipsGroup.position.lerp(_targetPos, smoothFactor);
    }

    (Object.keys(activeRotations) as BoneName[]).forEach((boneName) => {
      const grp = boneRefs.current[boneName];
      const qTuple: QuaternionTuple | undefined = activeRotations[boneName];
      if (!grp || !qTuple) return;
      _targetQuat.set(qTuple[0], qTuple[1], qTuple[2], qTuple[3]).normalize();
      grp.quaternion.slerp(_targetQuat, smoothFactor);
    });

    // Finger articulation
    const lCurl = restPoseOverride ? 0.15 : showHands ? frame?.hand_curl?.left ?? 0.2 : 0.2;
    const rCurl = restPoseOverride ? 0.15 : showHands ? frame?.hand_curl?.right ?? 0.2 : 0.2;
    if (leftFingersRef.current) {
      leftFingersRef.current.rotation.x = THREE.MathUtils.lerp(
        leftFingersRef.current.rotation.x,
        -lCurl * 1.15,
        smoothFactor
      );
    }
    if (rightFingersRef.current) {
      rightFingersRef.current.rotation.x = THREE.MathUtils.lerp(
        rightFingersRef.current.rotation.x,
        -rCurl * 1.15,
        smoothFactor
      );
    }

    // Subtle jaw / faceplate articulation
    if (jawRef.current && !restPoseOverride) {
      const targetJaw =
        showFace && frame?.face_blendshapes
          ? -0.002 - frame.face_blendshapes.jaw_open * 0.025
          : -0.002;
      jawRef.current.position.y = THREE.MathUtils.lerp(jawRef.current.position.y, targetJaw, smoothFactor);
    }
  });

  const primaryMatProps = {
    color: primary,
    metalness: preset.metalness,
    roughness: preset.roughness,
    wireframe,
  };
  const secondaryMatProps = {
    color: secondary,
    metalness: Math.min(0.9, preset.metalness + 0.15),
    roughness: Math.max(0.18, preset.roughness - 0.15),
    wireframe,
  };

  return (
    <group scale={scale}>
      {/* Root / Hips */}
      <group ref={setBoneRef('hips')} position={[0, 0.91, 0]}>
        {/* Pelvis Core */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.24, 0.11, 0.15]} />
          <meshStandardMaterial {...secondaryMatProps} />
        </mesh>
        <mesh position={[0, -0.02, 0.072]} castShadow>
          <boxGeometry args={[0.09, 0.045, 0.02]} />
          <meshStandardMaterial color={accent} roughness={0.32} metalness={0.5} wireframe={wireframe} />
        </mesh>

        {/* Spine */}
        <group ref={setBoneRef('spine')} position={[0, 0.09, 0]}>
          <mesh position={[0, 0.07, 0]} castShadow>
            <cylinderGeometry args={[0.095, 0.088, 0.16, 16]} />
            <meshStandardMaterial {...secondaryMatProps} />
          </mesh>

          {/* Chest */}
          <group ref={setBoneRef('chest')} position={[0, 0.16, 0]}>
            {/* Thoracic Shell */}
            <mesh position={[0, 0.09, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.28, 0.21, 0.17]} />
              <meshStandardMaterial {...primaryMatProps} />
            </mesh>
            {/* Sternum Accent */}
            <mesh position={[0, 0.1, 0.088]} castShadow>
              <boxGeometry args={[0.055, 0.11, 0.015]} />
              <meshStandardMaterial color={accent} roughness={0.3} metalness={0.4} wireframe={wireframe} />
            </mesh>
            {/* Shoulder Yoke */}
            <mesh position={[0, 0.17, 0]} castShadow>
              <boxGeometry args={[0.35, 0.06, 0.13]} />
              <meshStandardMaterial {...secondaryMatProps} />
            </mesh>

            {/* Neck */}
            <group ref={setBoneRef('neck')} position={[0, 0.22, 0]}>
              <mesh position={[0, 0.045, 0]} castShadow>
                <cylinderGeometry args={[0.045, 0.055, 0.09, 14]} />
                <meshStandardMaterial {...secondaryMatProps} />
              </mesh>

              {/* Head */}
              <group ref={setBoneRef('head')} position={[0, 0.11, 0]}>
                <mesh position={[0, 0.07, 0]} castShadow>
                  <boxGeometry args={[0.145, 0.175, 0.165]} />
                  <meshStandardMaterial {...primaryMatProps} />
                </mesh>
                {/* Visor */}
                <mesh position={[0, 0.09, 0.082]}>
                  <boxGeometry args={[0.115, 0.042, 0.018]} />
                  <meshStandardMaterial
                    color="#151517"
                    metalness={0.9}
                    roughness={0.12}
                    emissive={accent}
                    emissiveIntensity={0.28}
                    wireframe={wireframe}
                  />
                </mesh>
                {/* Jaw / Chin plate */}
                <mesh ref={jawRef} position={[0, -0.002, 0.076]} castShadow>
                  <boxGeometry args={[0.09, 0.036, 0.025]} />
                  <meshStandardMaterial {...secondaryMatProps} />
                </mesh>
              </group>
            </group>

            {/* Left Clavicle & Arm */}
            <group ref={setBoneRef('left_shoulder')} position={[0.07, 0.15, 0]}>
              <mesh position={[0.065, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.032, 0.036, 0.13, 12]} />
                <meshStandardMaterial {...secondaryMatProps} />
              </mesh>

              <group ref={setBoneRef('left_upper_arm')} position={[0.14, 0, 0]}>
                <BoneJointNode radius={0.048} color={jointHex} wireframe={wireframe} />
                <mesh position={[0, -0.14, 0]} castShadow>
                  <cylinderGeometry args={[0.045, 0.038, 0.25, 14]} />
                  <meshStandardMaterial {...primaryMatProps} />
                </mesh>

                <group ref={setBoneRef('left_forearm')} position={[0, -0.28, 0]}>
                  <BoneJointNode radius={0.038} color={jointHex} wireframe={wireframe} />
                  <mesh position={[0, -0.125, 0]} castShadow>
                    <cylinderGeometry args={[0.037, 0.028, 0.23, 14]} />
                    <meshStandardMaterial {...primaryMatProps} />
                  </mesh>

                  <group ref={setBoneRef('left_hand')} position={[0, -0.25, 0]}>
                    <BoneJointNode radius={0.026} color={jointHex} wireframe={wireframe} />
                    {/* Palm */}
                    <mesh position={[0, -0.042, 0]} castShadow>
                      <boxGeometry args={[0.034, 0.075, 0.065]} />
                      <meshStandardMaterial {...secondaryMatProps} />
                    </mesh>
                    {/* Thumb */}
                    <mesh position={[0.014, -0.032, 0.042]} rotation={[0.45, 0, 0]} castShadow>
                      <boxGeometry args={[0.018, 0.045, 0.018]} />
                      <meshStandardMaterial {...primaryMatProps} />
                    </mesh>
                    {/* Articulated Fingers Group */}
                    <group ref={leftFingersRef} position={[0, -0.08, 0]}>
                      {[-0.02, -0.007, 0.007, 0.02].map((zOff, idx) => (
                        <mesh key={idx} position={[0, -0.026, zOff]} castShadow>
                          <boxGeometry args={[0.015, 0.05, 0.012]} />
                          <meshStandardMaterial {...primaryMatProps} />
                        </mesh>
                      ))}
                    </group>
                  </group>
                </group>
              </group>
            </group>

            {/* Right Clavicle & Arm */}
            <group ref={setBoneRef('right_shoulder')} position={[-0.07, 0.15, 0]}>
              <mesh position={[-0.065, 0, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
                <cylinderGeometry args={[0.032, 0.036, 0.13, 12]} />
                <meshStandardMaterial {...secondaryMatProps} />
              </mesh>

              <group ref={setBoneRef('right_upper_arm')} position={[-0.14, 0, 0]}>
                <BoneJointNode radius={0.048} color={jointHex} wireframe={wireframe} />
                <mesh position={[0, -0.14, 0]} castShadow>
                  <cylinderGeometry args={[0.045, 0.038, 0.25, 14]} />
                  <meshStandardMaterial {...primaryMatProps} />
                </mesh>

                <group ref={setBoneRef('right_forearm')} position={[0, -0.28, 0]}>
                  <BoneJointNode radius={0.038} color={jointHex} wireframe={wireframe} />
                  <mesh position={[0, -0.125, 0]} castShadow>
                    <cylinderGeometry args={[0.037, 0.028, 0.23, 14]} />
                    <meshStandardMaterial {...primaryMatProps} />
                  </mesh>

                  <group ref={setBoneRef('right_hand')} position={[0, -0.25, 0]}>
                    <BoneJointNode radius={0.026} color={jointHex} wireframe={wireframe} />
                    <mesh position={[0, -0.042, 0]} castShadow>
                      <boxGeometry args={[0.034, 0.075, 0.065]} />
                      <meshStandardMaterial {...secondaryMatProps} />
                    </mesh>
                    <mesh position={[-0.014, -0.032, 0.042]} rotation={[0.45, 0, 0]} castShadow>
                      <boxGeometry args={[0.018, 0.045, 0.018]} />
                      <meshStandardMaterial {...primaryMatProps} />
                    </mesh>
                    <group ref={rightFingersRef} position={[0, -0.08, 0]}>
                      {[-0.02, -0.007, 0.007, 0.02].map((zOff, idx) => (
                        <mesh key={idx} position={[0, -0.026, zOff]} castShadow>
                          <boxGeometry args={[0.015, 0.05, 0.012]} />
                          <meshStandardMaterial {...primaryMatProps} />
                        </mesh>
                      ))}
                    </group>
                  </group>
                </group>
              </group>
            </group>
          </group>
        </group>

        {/* Left Leg */}
        <group ref={setBoneRef('left_thigh')} position={[0.105, -0.04, 0]}>
          <BoneJointNode radius={0.052} color={jointHex} wireframe={wireframe} />
          <mesh position={[0, -0.205, 0]} castShadow>
            <cylinderGeometry args={[0.062, 0.048, 0.38, 16]} />
            <meshStandardMaterial {...primaryMatProps} />
          </mesh>

          <group ref={setBoneRef('left_shin')} position={[0, -0.41, 0]}>
            <BoneJointNode radius={0.044} color={jointHex} wireframe={wireframe} />
            <mesh position={[0, -0.2, 0]} castShadow>
              <cylinderGeometry args={[0.046, 0.034, 0.37, 16]} />
              <meshStandardMaterial {...primaryMatProps} />
            </mesh>

            <group ref={setBoneRef('left_foot')} position={[0, -0.4, 0]}>
              <BoneJointNode radius={0.032} color={jointHex} wireframe={wireframe} />
              <mesh position={[0, -0.035, 0.025]} castShadow>
                <boxGeometry args={[0.082, 0.052, 0.14]} />
                <meshStandardMaterial {...secondaryMatProps} />
              </mesh>
              <group ref={setBoneRef('left_toe')} position={[0, -0.035, 0.095]}>
                <mesh position={[0, -0.005, 0.032]} castShadow>
                  <boxGeometry args={[0.08, 0.036, 0.07]} />
                  <meshStandardMaterial color={accent} roughness={0.5} metalness={0.2} wireframe={wireframe} />
                </mesh>
              </group>
            </group>
          </group>
        </group>

        {/* Right Leg */}
        <group ref={setBoneRef('right_thigh')} position={[-0.105, -0.04, 0]}>
          <BoneJointNode radius={0.052} color={jointHex} wireframe={wireframe} />
          <mesh position={[0, -0.205, 0]} castShadow>
            <cylinderGeometry args={[0.062, 0.048, 0.38, 16]} />
            <meshStandardMaterial {...primaryMatProps} />
          </mesh>

          <group ref={setBoneRef('right_shin')} position={[0, -0.41, 0]}>
            <BoneJointNode radius={0.044} color={jointHex} wireframe={wireframe} />
            <mesh position={[0, -0.2, 0]} castShadow>
              <cylinderGeometry args={[0.046, 0.034, 0.37, 16]} />
              <meshStandardMaterial {...primaryMatProps} />
            </mesh>

            <group ref={setBoneRef('right_foot')} position={[0, -0.4, 0]}>
              <BoneJointNode radius={0.032} color={jointHex} wireframe={wireframe} />
              <mesh position={[0, -0.035, 0.025]} castShadow>
                <boxGeometry args={[0.082, 0.052, 0.14]} />
                <meshStandardMaterial {...secondaryMatProps} />
              </mesh>
              <group ref={setBoneRef('right_toe')} position={[0, -0.035, 0.095]}>
                <mesh position={[0, -0.005, 0.032]} castShadow>
                  <boxGeometry args={[0.08, 0.036, 0.07]} />
                  <meshStandardMaterial color={accent} roughness={0.5} metalness={0.2} wireframe={wireframe} />
                </mesh>
              </group>
            </group>
          </group>
        </group>

        {/* Optional Internal Skeleton Axis Overlay */}
        {showSkeletonOverlay && <axesHelper args={[0.35]} />}
      </group>
    </group>
  );
}

function CustomGlbAvatar({
  customGlb,
  frame,
  scale = 1,
  wireframe = false,
  restPoseOverride = null,
  boneMapping = {},
}: {
  customGlb: CustomGlbAsset;
  frame: MotionFrame | null;
  scale?: number;
  wireframe?: boolean;
  restPoseOverride?: RestPoseMode | null;
  boneMapping?: Partial<Record<BoneName, string>>;
}) {
  const [sceneObj, setSceneObj] = useState<THREE.Group | null>(null);
  const bonesByNameRef = useRef<Map<string, THREE.Bone>>(new Map());
  const restQuatsRef = useRef<Map<string, THREE.Quaternion>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader();
    loader.load(
      customGlb.objectUrl,
      (gltf) => {
        if (cancelled) return;
        const root = gltf.scene;
        const boneMap = new Map<string, THREE.Bone>();
        const restMap = new Map<string, THREE.Quaternion>();

        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            if (obj.material && !Array.isArray(obj.material)) {
              obj.material.wireframe = wireframe;
            }
          }
          if (obj instanceof THREE.Bone) {
            boneMap.set(obj.name, obj);
            restMap.set(obj.name, obj.quaternion.clone());
          }
        });

        // Normalize height to ~1.72m grounded at y=0
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.y, 0.01);
        const normScale = 1.72 / maxDim;
        root.scale.setScalar(normScale);
        box.setFromObject(root);
        root.position.y -= box.min.y;

        bonesByNameRef.current = boneMap;
        restQuatsRef.current = restMap;
        setSceneObj(root);
      },
      undefined,
      () => {
        if (!cancelled) setSceneObj(null);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [customGlb.objectUrl, wireframe]);

  const neutralRotations = useMemo(
    () => createNeutralPoseRotations(restPoseOverride ?? 'a-pose'),
    [restPoseOverride]
  );

  useFrame((_state, delta) => {
    if (!sceneObj || !customGlb.isCompatibleRig) return;
    const activeRotations = restPoseOverride
      ? neutralRotations
      : frame?.rotations ?? neutralRotations;
    const smooth = 1 - Math.exp(-18 * Math.min(delta, 0.05));

    (Object.keys(activeRotations) as BoneName[]).forEach((canonName) => {
      const targetBoneName = boneMapping[canonName] ?? customGlb.mappedBones[canonName];
      if (!targetBoneName) return;
      const bone = bonesByNameRef.current.get(targetBoneName);
      const restQ = restQuatsRef.current.get(targetBoneName);
      const qTuple = activeRotations[canonName];
      if (!bone || !restQ || !qTuple) return;
      _targetQuat.set(qTuple[0], qTuple[1], qTuple[2], qTuple[3]).normalize();
      _targetQuat.premultiply(restQ);
      bone.quaternion.slerp(_targetQuat, smooth);
    });
  });

  if (!sceneObj) return null;
  return (
    <group scale={scale}>
      <primitive object={sceneObj} />
    </group>
  );
}

export function inspectGlbCompatibility(root: THREE.Object3D): {
  bonesFound: string[];
  hasSkinnedMesh: boolean;
  isCompatibleRig: boolean;
  mappedBones: Partial<Record<BoneName, string>>;
  compatibilityNote: string;
} {
  const bonesSet = new Set<string>();
  let hasSkinnedMesh = false;

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      hasSkinnedMesh = true;
      obj.skeleton?.bones.forEach((b) => bonesSet.add(b.name));
    }
    if (obj instanceof THREE.Bone) {
      bonesSet.add(obj.name);
    }
  });

  const bonesFound = Array.from(bonesSet);
  const mappedBones: Partial<Record<BoneName, string>> = {};

  for (const def of HUMANOID_BONE_HIERARCHY) {
    const match = bonesFound.find((bName) => {
      const lower = bName.toLowerCase().replace(/[^a-z0-9]/g, '');
      return def.aliases.some((alias) => lower.includes(alias.toLowerCase().replace(/[^a-z0-9]/g, '')));
    });
    if (match) {
      mappedBones[def.name] = match;
    }
  }

  const mappedCount = Object.keys(mappedBones).length;
  const isCompatibleRig = hasSkinnedMesh && mappedCount >= 6;
  const compatibilityNote = !hasSkinnedMesh
    ? 'No SkinnedMesh detected. Unrigged static meshes cannot receive skeletal mocap retargeting.'
    : mappedCount < 6
      ? `Found ${bonesFound.length} bones, but only ${mappedCount} matched humanoid joints. Map core bones or use a standard humanoid rig.`
      : `Rigged SkinnedMesh verified (${bonesFound.length} bones, ${mappedCount}/21 auto-mapped).`;

  return {
    bonesFound,
    hasSkinnedMesh,
    isCompatibleRig,
    mappedBones,
    compatibilityNote,
  };
}

export const ArticulatedAvatar: React.FC<ArticulatedAvatarProps> = (props) => {
  if (props.avatarId === 'custom-glb' && props.customGlb) {
    return (
      <CustomGlbAvatar
        customGlb={props.customGlb}
        frame={props.frame}
        scale={props.scale}
        wireframe={props.wireframe}
        restPoseOverride={props.restPoseOverride}
        boneMapping={props.boneMapping}
      />
    );
  }
  return <ProceduralHumanoid {...props} />;
};
