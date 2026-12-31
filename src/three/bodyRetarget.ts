import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Bone, Object3D } from 'three';
import { HUMANOID_BONE_HIERARCHY } from '../data/skeletonTopology.ts';
import { AVATAR_FINGER_MAP, trackingAnchor } from './avatarRig.ts';
import type { inspectAvatarRig } from './avatarRig.ts';
import { calibrateHands, HandRetargeter, observeHand } from './handRetarget.ts';
import type { HandReferences } from './handRetarget.ts';
import { AvatarStabilizer, motionReference } from './avatarStabilization.ts';
import type { MotionReference, StabilizationOptions } from './avatarStabilization.ts';
import type { BoneName, Vec3Tuple } from '../types/motion';
import type { LivePose } from '../types/tracking';

const up = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
function unit(value: Vector3) {
  const squared = value.lengthSq();
  return Number.isFinite(squared) && squared > 1e-6 ? value.multiplyScalar(1 / Math.sqrt(squared)) : null;
}
const direction = (from?: Vec3Tuple | null, to?: Vec3Tuple | null) =>
  from && to ? unit(new Vector3(...to).sub(new Vector3(...from))) : null;
const midpoint = (a?: Vec3Tuple | null, b?: Vec3Tuple | null) =>
  a && b ? new Vector3(...a).lerp(new Vector3(...b), .5).toArray() : null;

function axes(x: Vector3 | null, y: Vector3 | null, z?: Vector3 | null) {
  if (!x) return null;
  const normal = y ? unit(new Vector3().crossVectors(x, y))
    : z && unit(z.clone().addScaledVector(x, -x.dot(z)));
  if (!normal) return null;
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(normal, x), normal));
}

function observe(pose: LivePose, threshold: number) {
  const points = new Map<number, Vec3Tuple>();
  if (pose.tracking !== 'tracked' && pose.tracking !== 'low_confidence') return points;
  for (const joint of pose.body) {
    const point = pose.smoothing.enabled ? joint.stabilized ?? joint.canonical : joint.canonical;
    const scores = [joint.visibility, joint.presence, joint.confidence].filter((score): score is number => score != null);
    if (joint.valid && point?.every(Number.isFinite) && scores.length
      && scores.every((score) => Number.isFinite(score) && score >= threshold)) points.set(joint.id, point);
  }
  return points;
}

const segments = [
  ['left_shoulder', 'left_upper_arm'], ['left_upper_arm', 'left_forearm'], ['left_forearm', 'left_hand'],
  ['right_shoulder', 'right_upper_arm'], ['right_upper_arm', 'right_forearm'], ['right_forearm', 'right_hand'],
  ['left_thigh', 'left_shin'], ['left_shin', 'left_foot'], ['left_foot', 'left_toe'],
  ['right_thigh', 'right_shin'], ['right_shin', 'right_foot'], ['right_foot', 'right_toe'],
] as const;
const aimBones = new Map<BoneName, BoneName>(segments);

function geometry(points: Map<number, Vec3Tuple>) {
  const anchor = (name: BoneName) => trackingAnchor(name, points);
  const torsoUp = direction(anchor('hips'), anchor('neck'));
  const pelvis = axes(direction(points.get(24), points.get(23)), up);
  const torso = axes(direction(points.get(12), points.get(11)), torsoUp);
  const head = axes(direction(points.get(8), points.get(7)), null, direction(anchor('head'), points.get(0)));
  const aims = new Map<BoneName, Vector3>();
  for (const [role, child] of segments) {
    const aim = direction(anchor(role), anchor(child));
    if (aim) aims.set(role, aim);
  }
  for (const [role, pinky, index] of [['left_hand', 17, 19], ['right_hand', 18, 20]] as const) {
    const aim = direction(anchor(role), midpoint(points.get(pinky), points.get(index)));
    if (aim) aims.set(role, aim);
  }
  return { pelvis, torso, head, torsoUp, aims };
}

interface Orientation {
  pelvis: Quaternion;
  torso: Quaternion;
  head: Quaternion;
}

export interface PerformerReference extends Orientation {
  session: string;
  shoulders: ReadonlyMap<BoneName, Vector3>;
  hands: HandReferences;
  motion: MotionReference;
}

export function calibratePerformer(pose: LivePose): PerformerReference | null {
  if (pose.tracking !== 'tracked') return null;
  const points = observe(pose, .65);
  const { pelvis, torso, head, torsoUp, aims } = geometry(points);
  if (!pelvis || !torso || !head || !torsoUp || torsoUp.dot(up) < .92
    || forward.clone().applyQuaternion(head).dot(forward) < .65
    || forward.clone().applyQuaternion(pelvis).dot(forward) < .65) return null;
  for (const side of ['left', 'right'] as const) {
    for (const [upper, lower] of [[aims.get(`${side}_upper_arm`), aims.get(`${side}_forearm`)],
      [aims.get(`${side}_thigh`), aims.get(`${side}_shin`)]]) {
      if (!upper || !lower || upper.dot(up) > -.78 || upper.dot(lower) < .82) return null;
    }
  }
  return { session: pose.session_id, pelvis, torso, head, shoulders: aims,
    hands: calibrateHands(pose), motion: motionReference(pose, points) };
}

interface RestJoint {
  role: BoneName;
  bone: Bone;
  local: Quaternion;
  world: Quaternion;
  axis: Vector3 | null;
  target: Quaternion;
  seenAt: number;
}

export const MAX_POSE_AGE_MS = 400;
const legacyMotion = { ik: false, rootMotion: false, footLocking: false };

export class BodyRetargeter {
  private readonly scene: Object3D;
  private joints: RestJoint[] = [];
  private sample: ReturnType<typeof geometry> | null = null;
  private lastPose: LivePose | null = null;
  private readonly toRig: Quaternion;
  private readonly parentInverse = new Quaternion();
  private readonly displayRotation = new Quaternion();
  private readonly target = new Quaternion();
  private readonly aim = new Vector3();
  private readonly fingers: HandRetargeter;
  private hands: Record<'left' | 'right', ReturnType<typeof observeHand>> = { left: null, right: null };
  private handsEnabled = false;
  private readonly stabilization: AvatarStabilizer;
  private tracking: { pose: LivePose; points: Map<number, Vec3Tuple> } | null = null;

  constructor(scene: Object3D, rig: ReturnType<typeof inspectAvatarRig>) {
    this.scene = scene;
    this.fingers = new HandRetargeter(rig);
    this.stabilization = new AvatarStabilizer(scene, rig);
    this.toRig = new Quaternion(...rig.reference?.canonicalToRig ?? [0, 0, 0, 1]);
    for (const { name: role } of HUMANOID_BONE_HIERARCHY) {
      const bone = rig.mappedNodes.get(role);
      if (!bone?.parent) continue;
      const child = aimBones.get(role);
      const middle = AVATAR_FINGER_MAP.find(({ from, side }) => from === 9 && role === `${side}_hand`);
      const endpoint = child ? rig.mappedNodes.get(child) : middle ? rig.assigned.get(middle.node) : undefined;
      const axis = endpoint ? unit(endpoint.getWorldPosition(new Vector3()).sub(bone.getWorldPosition(new Vector3()))) : null;
      axis?.applyQuaternion(bone.parent.getWorldQuaternion(new Quaternion()).invert());
      this.joints.push({ role, bone, local: bone.quaternion.clone(), world: bone.getWorldQuaternion(new Quaternion()),
        axis, target: bone.quaternion.clone(), seenAt: -Infinity });
    }
  }

  reset() {
    this.lastPose = this.sample = this.tracking = null;
    this.hands = { left: null, right: null };
    this.fingers.reset();
    this.stabilization.reset();
    for (const joint of this.joints) {
      joint.bone.quaternion.copy(joint.local);
      joint.target.copy(joint.local);
      joint.seenAt = -Infinity;
    }
  }

  step(pose: LivePose | null, reference: PerformerReference, now: number, dt: number,
    handsEnabled = false, options: StabilizationOptions = legacyMotion) {
    if (pose !== this.lastPose || handsEnabled !== this.handsEnabled) {
      this.lastPose = pose;
      this.handsEnabled = handsEnabled;
      const current = pose?.session_id === reference.session ? pose : null;
      this.tracking = current ? { pose: current, points: observe(current, .55) } : null;
      this.sample = this.tracking ? geometry(this.tracking.points) : null;
      this.hands = {
        left: handsEnabled && reference.hands.left ? observeHand(current, 'left') : null,
        right: handsEnabled && reference.hands.right ? observeHand(current, 'right') : null,
      };
    }
    const sample = this.sample;
    const adapter = this.toRig.clone().multiply(reference.pelvis.clone().invert());
    const adapterInverse = adapter.clone().invert();
    const delta = (current: Quaternion | null | undefined, neutral: Quaternion) =>
      current ? adapter.clone().multiply(current).multiply(neutral.clone().invert()).multiply(adapterInverse) : null;
    const pelvis = delta(sample?.pelvis, reference.pelvis);
    const torso = delta(sample?.torso, reference.torso);
    const head = delta(sample?.head, reference.head);
    const frames: Partial<Record<BoneName, Quaternion | null>> = {
      hips: pelvis, spine: torso && pelvis?.clone().slerp(torso, .45), chest: torso,
      neck: head && torso?.clone().slerp(head, .35), head,
    };
    const wrists = {
      left_hand: this.fingers.wrist('left', this.hands.left, adapter),
      right_hand: this.fingers.wrist('right', this.hands.right, adapter),
    };
    this.displayRotation.identity();
    this.scene.parent?.getWorldQuaternion(this.displayRotation);
    const seconds = Math.min(.05, Math.max(0, dt));
    const blend = 1 - Math.exp(-seconds / .085);
    let animating = this.stabilization.begin(this.tracking, reference.motion, options, this.toRig, now, seconds);
    for (const joint of this.joints) {
      const { role, bone, local, world, axis, target } = joint;
      if (!axis && !(role in frames)) continue;
      bone.parent!.getWorldQuaternion(this.parentInverse).invert().multiply(this.displayRotation);
      const wrist = role === 'left_hand' || role === 'right_hand' ? wrists[role] : null;
      const rotation = frames[role];
      const solved = axis && this.stabilization.aim(role, this.tracking, reference.motion, options,
        adapter, this.toRig, role.endsWith('arm') ? torso : pelvis, now, seconds);
      const trackedAim = solved || sample?.aims.get(role);
      if (wrist) {
        target.copy(this.parentInverse).multiply(wrist).normalize();
        const angle = local.angleTo(target);
        if (angle > 2.35) target.slerp(local, 1 - 2.35 / angle).normalize();
        joint.seenAt = now;
      } else if (rotation) {
        target.copy(this.parentInverse).multiply(rotation).multiply(world);
        joint.seenAt = now;
      } else if (axis && trackedAim) {
        this.aim.copy(trackedAim);
        if (!solved) this.aim.applyQuaternion(adapter);
        this.aim.applyQuaternion(this.parentInverse);
        if (role.endsWith('_shoulder')) {
          const neutral = reference.shoulders.get(role);
          if (neutral) {
            const correction = delta(sample?.torso, reference.torso);
            const expected = neutral.clone().applyQuaternion(adapter);
            if (correction) expected.applyQuaternion(correction);
            expected.applyQuaternion(this.parentInverse);
            this.aim.applyQuaternion(this.target.setFromUnitVectors(expected, axis));
          }
        }
        // shortcut: hold ambiguous 180-degree twist until the direction separates, upgrade with a tracked roll axis.
        const agreement = axis.dot(this.aim);
        if (agreement > -.985) {
          target.copy(this.target.setFromUnitVectors(axis, this.aim)).multiply(local).normalize();
          joint.seenAt = now;
        } else if (solved) {
          // Near the antipode, continue from the current bone axis to avoid a rest-axis twist flip.
          const previous = axis.clone().applyQuaternion(bone.quaternion.clone().multiply(local.clone().invert()));
          if (previous.dot(this.aim) > -.985) {
            target.copy(this.target.setFromUnitVectors(previous, this.aim)).multiply(bone.quaternion).normalize();
            joint.seenAt = now;
          }
        }
      }
      const age = now - joint.seenAt;
      const goal = age > 160 ? local : target;
      const angle = bone.quaternion.angleTo(goal);
      if (angle > .002) {
        const adaptive = angle > .14 ? .042 : .11;
        const weight = options.ik ? 1 - Math.exp(-seconds / (age > 160 ? .16 : adaptive)) : blend;
        bone.quaternion.slerp(goal, weight).normalize();
        animating = true;
      } else if (angle > 0) bone.quaternion.copy(goal);
      if (age > 0 && age <= 160) animating = true;
    }
    return this.fingers.step(this.hands, reference.hands, handsEnabled, now, blend) || animating;
  }
}
