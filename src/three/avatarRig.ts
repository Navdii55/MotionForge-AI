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
export const REQUIRED_BODY_ROLES = HUMANOID_BONE_HIERARCHY.filter(({ name }) =>
  !['chest', 'neck', 'head', 'left_shoulder', 'right_shoulder', 'left_toe', 'right_toe'].includes(name)).map(({ name }) => name);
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

const normalized = (name: string) => name.toLowerCase().replace(/^.*[:|]/, '')
  .replace(/^(mixamorig\d*|def[._-]|bip0*1[ ._-]?)/, '').replace(/[^a-z0-9]/g, '');

function aliases(role: BoneName, exact: string, existing: string[]) {
  const [side, ...segments] = role.split('_');
  const suffix = side[0];
  const part = segments.join('_');
  const variants: Record<string, string[]> = {
    shoulder: ['clavicle', 'collar'], upper_arm: ['upperarm', 'arm'], forearm: ['forearm', 'lowerarm'],
    thigh: ['thigh', 'upleg', 'upperleg'], shin: ['shin', 'calf', 'leg', 'lowerleg'], toe: ['toe', 'toebase', 'ball'],
  };
  const sided = part ? (variants[part] ?? [part]).flatMap((base) => [side + base, base + side, base + suffix, suffix + base]) : [];
  const torso = role === 'chest' ? ['upperchest', 'spine003', 'spine002', 'spine02'] :
    role === 'spine' ? ['spine001'] : role === 'neck' ? ['neck001'] : [];
  return [exact, role, ...existing, ...sided, ...torso].map(normalized);
}

export type AvatarAssignments = Record<string, string | null>;

export function inspectAvatarRig(root: Object3D, mapping = AVATAR_BODY_MAP, assignments: AvatarAssignments = {}) {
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
  const assigned = new Map<string, Bone>();
  const choices = [...skinBones].filter((bone) => isUnder(bone, root));
  const used = new Set<Bone>();
  const choose = (role: string, names: string[], parent: Bone | undefined) => {
    const id = assignments[role];
    const candidates = names.map((name) => choices.filter((bone) => normalized(bone.name) === name));
    const eligible = id !== undefined ? choices.filter((bone) => bone.uuid === id)
      : candidates.find((matches) => matches.some((bone) => !used.has(bone) && (!parent || isUnder(bone, parent))))
        ?? candidates.find((matches) => matches.length) ?? [];
    const matches = eligible.filter((bone) => !used.has(bone) && (!parent || isUnder(bone, parent)));
    if (matches.length !== 1) return { reason: matches.length > 1 ? 'ambiguous' :
      eligible.some((bone) => used.has(bone)) ? 'already assigned' : eligible.length ? 'incompatible hierarchy' : 'missing' };
    const bone = matches[0];
    used.add(bone);
    assigned.set(role, bone);
    return { bone };
  };
  if (!skinBones.size) issues.push('No weighted skin was found.');
  for (const { name, parent, label, aliases: existing } of HUMANOID_BONE_HIERARCHY) {
    let ancestor = parent;
    while (ancestor && !mappedNodes.has(ancestor) && !REQUIRED_BODY_ROLES.includes(ancestor)) {
      ancestor = HUMANOID_BONE_HIERARCHY.find(({ name: role }) => role === ancestor)?.parent ?? null;
    }
    const names = mapping === AVATAR_BODY_MAP ? aliases(name, mapping[name].node, existing) : [normalized(mapping[name].node)];
    const { bone, reason } = choose(name, names, ancestor ? mappedNodes.get(ancestor) : undefined);
    if (!bone || (ancestor && !mappedNodes.has(ancestor))) {
      issues.push(`${label} · ${!bone ? reason : 'incompatible hierarchy'} (${mapping[name].node})`);
      if (bone) { used.delete(bone); assigned.delete(name); }
      continue;
    }
    const scenePosition = bone.getWorldPosition(new Vector3()).toArray();
    const localPosition = bone.position.toArray();
    const localRotation = bone.quaternion.toArray();
    if (![...scenePosition, ...localPosition, ...localRotation].every(Number.isFinite)
      || Math.abs(bone.quaternion.lengthSq() - 1) > .001) {
      issues.push(`${label} · invalid rest transform`);
      used.delete(bone);
      assigned.delete(name);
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
  const fingers = new Map<string, { bone: Bone; tip?: Object3D; localRotation: QuaternionTuple }>();
  const fingerIssues: string[] = [];
  for (const entry of AVATAR_FINGER_MAP) {
    const previous = AVATAR_FINGER_MAP.find((item) => item.side === entry.side && item.digit === entry.digit && item.segment === entry.segment - 1);
    const parent = previous ? assigned.get(previous.node) : mappedNodes.get(`${entry.side}_hand`);
    const suffix = entry.side[0];
    const number = entry.segment + 1;
    const names = [entry.node, ...[entry.digit, ...(entry.digit === 'pinky' ? ['little'] : [])].flatMap((digit) =>
      [`${entry.side}hand${digit}${number}`, `${entry.side}${digit}${number}`, `${digit}${number}${suffix}`,
        `f${digit}0${number}${suffix}`, `${digit}0${number}${suffix}`])].map(normalized);
    const { bone } = parent ? choose(entry.node, names, parent) : {};
    if (bone) {
      const tip = bone.children.find((child) => normalized(child.name) === normalized(entry.child) && child.position.lengthSq() > 1e-12);
      fingers.set(entry.node, { bone, tip, localRotation: bone.quaternion.toArray() });
    } else fingerIssues.push(entry.label);
  }
  for (const entry of AVATAR_FINGER_MAP) {
    const finger = fingers.get(entry.node);
    const next = AVATAR_FINGER_MAP.find((item) => item.side === entry.side && item.digit === entry.digit && item.segment === entry.segment + 1);
    if (finger && next) finger.tip = fingers.get(next.node)?.bone;
    if (finger && next && !finger.tip) {
      fingers.delete(entry.node);
      fingerIssues.push(entry.label);
    }
  }
  const requiredMissing = REQUIRED_BODY_ROLES.filter((role) => !bones.has(role));
  const chain = (upper: BoneName, middle: BoneName, end: BoneName) => {
    const start = mappedNodes.get(upper), mid = mappedNodes.get(middle), tip = mappedNodes.get(end);
    return !!(start && mid && tip && isUnder(mid, start) && isUnder(tip, mid));
  };
  const legs = HAND_SIDES.some((side) => chain(`${side}_thigh`, `${side}_shin`, `${side}_foot`));
  const handSides = HAND_SIDES.filter((side) => {
    const palm = [0, 5, 9, 17].map((from) => {
      const entry = AVATAR_FINGER_MAP.find((item) => item.side === side && item.from === from);
      return (entry ? assigned.get(entry.node) : mappedNodes.get(`${side}_hand`))?.getWorldPosition(new Vector3());
    });
    const [wrist, index, middle, little] = palm;
    return wrist && index && middle && little &&
      index.sub(little).normalize().cross(middle.sub(wrist).normalize()).lengthSq() >= .16;
  });
  return { bones, mappedNodes, fingers, fingerIssues, assigned, choices, edges, links, issues, reference, requiredMissing,
    capabilities: { body: !!reference && !requiredMissing.length, hands: handSides.length > 0, ik: legs || HAND_SIDES.some((side) =>
      chain(`${side}_upper_arm`, `${side}_forearm`, `${side}_hand`)), rootMotion: !!reference, footLocking: legs },
    skinJointCount: skinBones.size };
}

function restReference(bones: ReadonlyMap<BoneName, RestBone>): RestReference | null {
  const hip = bones.get('hips')?.scenePosition;
  const shoulders = HAND_SIDES.map((side) => bones.get(`${side}_upper_arm`)?.scenePosition);
  const neck = bones.get('neck')?.scenePosition ?? (shoulders[0] && shoulders[1]
    ? new Vector3(...shoulders[0]).lerp(new Vector3(...shoulders[1]), .5).toArray() : undefined);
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
