import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { Bone } from 'three';
import { AVATAR_FINGER_MAP, HAND_SIDES } from './avatarRig.ts';
import type { HandSide, inspectAvatarRig } from './avatarRig.ts';
import type { LivePose } from '../types/tracking';

type Finger = typeof AVATAR_FINGER_MAP[number];
type Points = ReadonlyMap<number, Vector3>;
type Angles = { flex: number; spread: number };
type HandSample = { palm: Quaternion; angles: Map<number, Angles> };
export type HandReferences = Partial<Record<HandSide, Map<number, Angles>>>;

const normal = new Vector3(0, 0, 1);
function ray(points: Points, from: number, to: number) {
  const start = points.get(from);
  const end = points.get(to);
  if (!start || !end) return null;
  const axis = end.clone().sub(start);
  const length = axis.length();
  return length > .001 && Number.isFinite(length) ? axis.multiplyScalar(1 / length) : null;
}

function palmFrame(points: Points) {
  const lateral = ray(points, 17, 5);
  const forward = ray(points, 0, 9);
  if (!lateral || !forward) return null;
  const depth = lateral.cross(forward);
  if (depth.lengthSq() < .16) return null;
  depth.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(forward.clone().cross(depth), forward, depth));
}

function wrap(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export function observeHand(pose: LivePose | null, side: HandSide): HandSample | null {
  if (!pose || (pose.tracking !== 'tracked' && pose.tracking !== 'low_confidence')) return null;
  const hand = pose.hands?.[side];
  // The anatomical namespace is assigned by the backend; the model label is diagnostic.
  if (!hand || hand.seq !== pose.seq || hand.t_ms !== pose.t_ms
    || hand.body_wrist_id !== (side === 'left' ? 15 : 16)
    || hand.handedness_score == null || !(hand.handedness_score >= .65)) return null;
  const points = new Map<number, Vector3>();
  for (const joint of hand.landmarks) {
    const point = pose.smoothing.enabled ? joint.stabilized ?? joint.canonical : joint.canonical;
    if (joint.valid && point?.every(Number.isFinite)
      && [joint.confidence, joint.visibility, joint.presence].every((score) => score == null || score >= .55)) {
      points.set(joint.id, new Vector3(...point));
    }
  }
  const palm = palmFrame(points);
  if (!palm) return null;
  const inverse = palm.clone().invert();
  const angles = new Map<number, Angles>();
  for (const { side: owner, from, to, segment } of AVATAR_FINGER_MAP) {
    if (owner !== side) continue;
    const direction = ray(points, from, to)?.applyQuaternion(inverse);
    const knuckle = from - segment;
    const base = ray(points, knuckle, knuckle + 1)?.applyQuaternion(inverse);
    const plane = base && base.y > .2 ? base : ray(points, 0, knuckle)?.applyQuaternion(inverse);
    if (!direction || !base || !plane) continue;
    // Use palm-relative azimuth for spread and each digit's plane for downstream flexion.
    const azimuth = Math.atan2(-plane.x, plane.y);
    const axial = direction.y * Math.cos(azimuth) - direction.x * Math.sin(azimuth);
    angles.set(from, { spread: azimuth, flex: Math.atan2(direction.z * (side === 'left' ? 1 : -1), axial) });
  }
  return { palm, angles };
}

export function calibrateHands(pose: LivePose): HandReferences {
  const references: HandReferences = {};
  for (const side of HAND_SIDES) {
    const hand = observeHand(pose, side);
    if (!hand || hand.angles.size !== 15) continue;
    const open = AVATAR_FINGER_MAP.filter((finger) => finger.side === side).every(({ from, segment, digit }) => {
      const flex = hand.angles.get(from)!.flex;
      const previous = segment ? hand.angles.get(from - 1)!.flex : 0;
      return Math.abs(wrap(flex - previous)) < (digit === 'thumb' ? .85 : .65);
    });
    if (open) references[side] = hand.angles;
  }
  return references;
}

interface FingerJoint {
  mapping: Finger;
  bone: Bone;
  rest: Quaternion;
  goal: Quaternion;
  bend: Vector3;
  spread: Vector3;
  seenAt: number;
}

export class HandRetargeter {
  private wrists = new Map<HandSide, Quaternion>();
  private joints: FingerJoint[] = [];
  private readonly scratch = new Quaternion();
  private readonly goal = new Quaternion();

  constructor(rig: ReturnType<typeof inspectAvatarRig>) {
    for (const side of HAND_SIDES) {
      const hand = rig.mappedNodes.get(`${side}_hand`);
      if (!hand) continue;
      const points = new Map([[0, hand.getWorldPosition(new Vector3())]]);
      for (const entry of AVATAR_FINGER_MAP) {
        const finger = rig.assigned.get(entry.node);
        if (entry.side === side && entry.segment === 0 && finger) points.set(entry.from, finger.getWorldPosition(new Vector3()));
      }
      const palm = palmFrame(points);
      if (!palm) continue;
      this.wrists.set(side, palm.clone().invert().multiply(hand.getWorldQuaternion(new Quaternion())));
      const palmar = normal.clone().applyQuaternion(palm).multiplyScalar(side === 'left' ? 1 : -1);
      for (const mapping of AVATAR_FINGER_MAP) {
        const finger = rig.fingers.get(mapping.node);
        if (mapping.side !== side || !finger) continue;
        const { bone, tip } = finger;
        const inverse = bone.parent!.getWorldQuaternion(new Quaternion()).invert();
        const spread = palmar.clone().applyQuaternion(inverse);
        const origin = bone.getWorldPosition(new Vector3());
        const forward = tip ? tip.getWorldPosition(new Vector3()).sub(origin) : origin.sub(bone.parent!.getWorldPosition(new Vector3()));
        forward.normalize().applyQuaternion(inverse);
        const bend = forward.cross(spread).normalize();
        if (bend.lengthSq() < .5) continue;
        this.joints.push({ mapping, bone, rest: bone.quaternion.clone(), goal: bone.quaternion.clone(),
          bend, spread: spread.multiplyScalar(side === 'left' ? 1 : -1), seenAt: -Infinity });
      }
    }
  }

  wrist(side: HandSide, observed: HandSample | null, adapter: Quaternion) {
    const offset = this.wrists.get(side);
    return observed && offset ? adapter.clone().multiply(observed.palm).multiply(offset) : null;
  }

  reset() {
    for (const joint of this.joints) {
      joint.bone.quaternion.copy(joint.rest);
      joint.seenAt = -Infinity;
    }
  }

  step(hands: Record<HandSide, HandSample | null>, calibration: HandReferences, enabled: boolean, now: number, blend: number) {
    let animating = false;
    for (const joint of this.joints) {
      const { mapping: { side, segment, digit, from }, bone, rest, goal, bend, spread } = joint;
      const angles = hands[side]?.angles;
      const neutral = calibration[side];
      const current = angles?.get(from);
      const baseline = neutral?.get(from);
      const previous = segment ? angles?.get(from - 1) : null;
      const previousNeutral = segment ? neutral?.get(from - 1) : null;
      if (enabled && current && baseline && (!segment || (previous && previousNeutral))) {
        const flex = wrap(current.flex - baseline.flex - ((previous?.flex ?? 0) - (previousNeutral?.flex ?? 0)));
        const abduction = segment ? 0 : wrap(current.spread - baseline.spread);
        const limit = digit === 'thumb' ? 1.45 : segment === 2 ? 1.55 : 1.9;
        goal.copy(this.goal.setFromAxisAngle(spread, MathUtils.clamp(abduction, -.52, .52)))
          .multiply(this.scratch.setFromAxisAngle(bend, MathUtils.clamp(flex, -.26, limit))).multiply(rest).normalize();
        joint.seenAt = now;
      }
      const age = now - joint.seenAt;
      const target = enabled && age <= 180 ? goal : rest;
      const angle = bone.quaternion.angleTo(target);
      if (angle > .002) {
        bone.quaternion.slerp(target, blend).normalize();
        animating = true;
      } else if (angle > 0) bone.quaternion.copy(target);
      if (enabled && age > 0 && age <= 180) animating = true;
    }
    return animating;
  }
}
