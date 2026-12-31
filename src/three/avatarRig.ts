import { Bone, Matrix4, Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { HUMANOID_BONE_HIERARCHY } from '../data/skeletonTopology.ts';
import type { BoneName, QuaternionTuple, Vec3Tuple } from '../types/motion';

type Anchor = readonly number[] | { torso: number };

export const AVATAR_BODY_MAP: Record<BoneName, { node: string; anchor: Anchor }> = {
  hips: { node: 'pelvis', anchor: [23, 24] },
  spine: { node: 'spine_01', anchor: { torso: 1 / 3 } },
  chest: { node: 'spine_03', anchor: { torso: 2 / 3 } },
  neck: { node: 'neck_01', anchor: [11, 12] },
  head: { node: 'Head', anchor: [7, 8] },
  left_shoulder: { node: 'clavicle_l', anchor: { torso: 2 / 3 } },
  left_upper_arm: { node: 'upperarm_l', anchor: [11] },
  left_forearm: { node: 'lowerarm_l', anchor: [13] },
  left_hand: { node: 'hand_l', anchor: [15] },
  right_shoulder: { node: 'clavicle_r', anchor: { torso: 2 / 3 } },
  right_upper_arm: { node: 'upperarm_r', anchor: [12] },
  right_forearm: { node: 'lowerarm_r', anchor: [14] },
  right_hand: { node: 'hand_r', anchor: [16] },
  left_thigh: { node: 'thigh_l', anchor: [23] },
  left_shin: { node: 'calf_l', anchor: [25] },
  left_foot: { node: 'foot_l', anchor: [27] },
  left_toe: { node: 'ball_l', anchor: [31] },
  right_thigh: { node: 'thigh_r', anchor: [24] },
  right_shin: { node: 'calf_r', anchor: [26] },
  right_foot: { node: 'foot_r', anchor: [28] },
  right_toe: { node: 'ball_r', anchor: [32] },
};

export const HAND_SIDES = ['left', 'right'] as const;
export type HandSide = typeof HAND_SIDES[number];
export const AVATAR_FINGER_MAP = HAND_SIDES.flatMap((side) =>
  (['thumb', 'index', 'middle', 'ring', 'pinky'] as const).flatMap((digit, index) =>
    [0, 1, 2].map((segment) => {
      const suffix = side === 'left' ? 'l' : 'r';
      const from = index * 4 + segment + 1;
      return { side, digit, segment, from, to: from + 1, node: `${digit}_0${segment + 1}_${suffix}`,
        child: segment === 2 ? `${digit}_04_leaf_${suffix}` : `${digit}_0${segment + 2}_${suffix}`,
        label: `${side === 'left' ? 'Left' : 'Right'} ${digit === 'pinky' ? 'little' : digit} ${segment + 1}` };
    })));

export function trackingAnchor(role: BoneName, joints: ReadonlyMap<number, Vec3Tuple | null>): Vec3Tuple | null {
  const mean = (ids: readonly number[]) => {
    const result = new Vector3();
    for (const id of ids) {
      const point = joints.get(id);
      if (!point?.every(Number.isFinite)) return null;
      result.add(new Vector3(...point));
    }
    return result.divideScalar(ids.length);
  };
  const anchor = AVATAR_BODY_MAP[role].anchor;
  if ('torso' in anchor) {
    const hip = mean([23, 24]);
    const shoulder = mean([11, 12]);
    return hip && shoulder ? hip.lerp(shoulder, anchor.torso).toArray() : null;
  }
  return mean(anchor)?.toArray() ?? null;
}

interface RestBone {
  name: string;
  parent: string | null;
  scenePosition: Vec3Tuple;
  localRotation: QuaternionTuple;
  localPosition: Vec3Tuple;
}
export interface RestReference {
  hip: Vec3Tuple;
  canonicalToRig: QuaternionTuple;
}

const isUnder = (node: Object3D, parent: Object3D): boolean => {
  for (let current = node.parent; current; current = current.parent) {
    if (current === parent) return true;
  }
  return false;
};

export function inspectAvatarRig(root: Object3D, mapping = AVATAR_BODY_MAP) {
  root.updateMatrixWorld(true);
  const skinBones = new Set<Bone>();
  root.traverse((node) => {
    if (node instanceof SkinnedMesh && node.geometry.getAttribute('skinIndex') && node.geometry.getAttribute('skinWeight')) {
      node.skeleton.bones.forEach((bone) => skinBones.add(bone));
    }
  });
  const mappedNodes = new Map<BoneName, Bone>();
  const bones = new Map<BoneName, RestBone>();
  const issues: string[] = [];
  if (!skinBones.size) issues.push('No weighted skin was found.');
  for (const { name, parent, label } of HUMANOID_BONE_HIERARCHY) {
    const expected = mapping[name].node;
    const matches = [...skinBones].filter((bone) => bone.name === expected);
    const bone = matches[0];
    if (!bone || matches.length !== 1 || !isUnder(bone, root)) {
      issues.push(`${label} · ${matches.length > 1 ? 'ambiguous' : 'missing'} (${expected})`);
      continue;
    }
    if (parent) {
      const ancestor = mappedNodes.get(parent);
      if (!ancestor || !isUnder(bone, ancestor)) {
        issues.push(`${label} · incompatible hierarchy (${expected})`);
        continue;
      }
    }
    const scenePosition = bone.getWorldPosition(new Vector3()).toArray();
    const localPosition = bone.position.toArray();
    const localRotation = bone.quaternion.toArray();
    if (![...scenePosition, ...localPosition, ...localRotation].every(Number.isFinite)
      || Math.abs(bone.quaternion.lengthSq() - 1) > .001) {
      issues.push(`${label} · invalid rest transform`);
      continue;
    }
    mappedNodes.set(name, bone);
    bones.set(name, { name: bone.name, parent: bone.parent?.name || null, scenePosition, localPosition, localRotation });
  }

  const edges = [...skinBones].flatMap((bone) =>
    bone.parent instanceof Bone && skinBones.has(bone.parent) ? [[bone.parent, bone] as const] : []);
  const links = new Float32Array(edges.flatMap(([parent, child]) =>
    [...parent.getWorldPosition(new Vector3()).toArray(), ...child.getWorldPosition(new Vector3()).toArray()]));
  const reference = restReference(bones);
  if (!reference) issues.push('The rig could not establish a non-degenerate rest reference.');
  const fingers = new Map<string, { bone: Bone; tip: Bone; localRotation: QuaternionTuple }>();
  const fingerIssues: string[] = [];
  for (const entry of AVATAR_FINGER_MAP) {
    const hand = mappedNodes.get(`${entry.side}_hand`);
    const parent = entry.segment === 0 ? hand : fingers.get(AVATAR_FINGER_MAP
      .find((other) => other.side === entry.side && other.to === entry.from)?.node ?? '')?.bone;
    const bone = parent?.children.find((child): child is Bone =>
      child instanceof Bone && child.name === entry.node && skinBones.has(child));
    const tip = bone?.children.find((child): child is Bone =>
      child instanceof Bone && child.name === entry.child && skinBones.has(child));
    if (bone && tip && tip.position.lengthSq() > 1e-8) {
      fingers.set(entry.node, { bone, tip, localRotation: bone.quaternion.toArray() });
    } else fingerIssues.push(entry.label);
  }
  return { bones, mappedNodes, fingers, fingerIssues, edges, links, issues, reference, skinJointCount: skinBones.size };
}

function restReference(bones: ReadonlyMap<BoneName, RestBone>): RestReference | null {
  const hip = bones.get('hips')?.scenePosition;
  const neck = bones.get('neck')?.scenePosition;
  const left = bones.get('left_thigh')?.scenePosition;
  const right = bones.get('right_thigh')?.scenePosition;
  if (!hip || !neck || !left || !right) return null;
  const lateral = new Vector3(...left).sub(new Vector3(...right));
  const vertical = new Vector3(...neck).sub(new Vector3(...hip));
  if (lateral.lengthSq() < 1e-8 || vertical.lengthSq() < 1e-8) return null;
  const y = vertical.normalize();
  const z = new Vector3().crossVectors(lateral.normalize(), y);
  if (z.lengthSq() < 1e-8) return null;
  z.normalize();
  const x = new Vector3().crossVectors(y, z).normalize();
  const canonicalToRig = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  return { hip, canonicalToRig: canonicalToRig.toArray() };
}

export function canonicalPointInRig(point: Vec3Tuple, reference: RestReference): Vec3Tuple {
  return new Vector3(...point).applyQuaternion(new Quaternion(...reference.canonicalToRig))
    .add(new Vector3(...reference.hip)).toArray();
}
