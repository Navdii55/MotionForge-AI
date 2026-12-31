import { MathUtils, Matrix4, Vector3 } from 'three';
import type { Bone, Object3D, Quaternion } from 'three';
import type { inspectAvatarRig } from './avatarRig.ts';
import type { BoneName, Vec3Tuple } from '../types/motion';
import type { LivePose } from '../types/tracking';

const { clamp } = MathUtils;
type Points = ReadonlyMap<number, Vec3Tuple>;
type Tracking = { pose: LivePose; points: Points };
export interface StabilizationOptions { ik: boolean; rootMotion: boolean; footLocking: boolean }
export const AVATAR_STABILIZATION = { ik: true, rootMotion: true, footLocking: true };

const chainSpecs = [
  { upper: 'left_upper_arm', lower: 'left_forearm', end: 'left_hand', ids: [11, 13, 15] },
  { upper: 'right_upper_arm', lower: 'right_forearm', end: 'right_hand', ids: [12, 14, 16] },
  { upper: 'left_thigh', lower: 'left_shin', end: 'left_foot', ids: [23, 25, 27], toe: 31 },
  { upper: 'right_thigh', lower: 'right_shin', end: 'right_foot', ids: [24, 26, 28], toe: 32 },
] as const;

function imageCenter({ pose, points }: Tracking, a: number, b: number) {
  const first = pose.body.find((joint) => joint.id === a)?.image;
  const second = pose.body.find((joint) => joint.id === b)?.image;
  const visible = (point: Vec3Tuple | null | undefined) => point?.slice(0, 2).every((value) => value >= 0 && value <= 1);
  return points.has(a) && points.has(b) && first && second && visible(first) && visible(second)
    ? new Vector3(...first).lerp(new Vector3(...second), .5) : null;
}

export function motionReference(pose: LivePose, points: Points) {
  const tracking = { pose, points };
  const hip = imageCenter(tracking, 23, 24);
  const shoulder = imageCenter(tracking, 11, 12);
  const left = imageCenter(tracking, 11, 11);
  const right = imageCenter(tracking, 12, 12);
  const imageHeight = hip && shoulder ? hip.y - shoulder.y : 0;
  const imageWidth = left && right ? Math.abs(left.x - right.x) : 0;
  return { points, hip: hip && imageHeight > .035 && imageWidth > .035 ? hip : null, imageHeight, imageWidth };
}

export type MotionReference = ReturnType<typeof motionReference>;

const position = (bone: Object3D) => bone.getWorldPosition(new Vector3());
const perpendicular = (v: Vector3, axis: Vector3) => v.clone().addScaledVector(axis, -v.dot(axis));

/** Solve a bounded hinge using the cosine rule. Pole is a direction from the chain origin. */
export function solveTwoBone(start: Vector3, target: Vector3, pole: Vector3, upper: number, lower: number, fallback: Vector3, maxBend: number) {
  const axis = target.clone().sub(start);
  const rawDistance = axis.length();
  if (!(rawDistance > 1e-5) || !Number.isFinite(rawDistance) || upper <= 0 || lower <= 0) return null;
  axis.divideScalar(rawDistance);
  const reach = (bend: number) => Math.sqrt(upper ** 2 + lower ** 2 + 2 * upper * lower * Math.cos(bend));
  const distance = clamp(rawDistance, reach(maxBend), reach(.055));
  const projected = perpendicular(pole, axis);
  const stable = perpendicular(fallback, axis);
  if (stable.lengthSq() < 1e-6) stable.crossVectors(axis, Math.abs(axis.y) < .9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0));
  stable.normalize();
  const poleWeight = clamp(projected.length() / ((upper + lower) * .10), 0, 1);
  const bend = projected.normalize();
  // A straight or reversed observation cannot flip the anatomical hinge.
  if (bend.dot(stable) < 0) bend.addScaledVector(stable, -bend.dot(stable));
  bend.multiplyScalar(poleWeight).addScaledVector(stable, 1.12 - poleWeight).normalize();
  const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
  const joint = start.clone().addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
  return { joint, end: start.clone().addScaledVector(axis, distance) };
}

export class FootContact {
  anchor: Vector3 | null = null;
  private planted: Vector3 | null = null;
  private observed: Vector3 | null = null;
  private at = -Infinity;
  private since = -Infinity;

  clear() {
    this.planted = this.anchor = this.observed = null;
    this.at = this.since = -Infinity;
  }

  update(observed: Vector3 | null, target: Vector3, time: number, legLength: number) {
    const dt = (time - this.at) / 1000;
    if (!observed || dt > .25 || dt < 0) this.clear();
    if (!observed) return;
    const speed = this.observed && dt > 0 ? this.observed.distanceTo(observed) / dt / legLength : Infinity;
    this.observed = observed.clone();
    this.at = time;
    if (Math.abs(observed.y) > legLength * (this.anchor ? .085 : .045) || speed > (this.anchor ? .65 : .18)
      || (this.planted && observed.distanceTo(this.planted) > legLength * .085)) {
      this.anchor = this.planted = null;
      this.since = time;
      return;
    }
    if (!this.anchor && time - this.since >= 150) {
      this.anchor = target.clone();
      this.planted = observed.clone();
    }
  }
}

type Chain = {
  spec: (typeof chainSpecs)[number];
  start: Bone;
  upperLength: number;
  lowerLength: number;
  contact: FootContact;
  weight: number;
  lastAnchor: Vector3;
};

export class AvatarStabilizer {
  private readonly hips: Bone | undefined;
  private readonly restHip: Vector3;
  private readonly chains: Chain[] = [];
  private readonly inverseDisplay = new Matrix4();
  private readonly inverseHipParent = new Matrix4();
  private readonly rootPosition = new Vector3();
  private readonly desiredRoot = new Vector3();
  private readonly rawRoot = new Vector3();
  private readonly lowerAims = new Map<BoneName, Vector3>();
  private rootSeen = -Infinity;
  private hasRoot = false;
  private lastTracking: Tracking | null = null;
  private contactsChanged = false;
  private lastObservationAt = -Infinity;

  constructor(scene: Object3D, rig: ReturnType<typeof inspectAvatarRig>) {
    this.hips = rig.mappedNodes.get('hips');
    this.restHip = this.hips?.position.clone() ?? new Vector3();
    if (this.hips?.parent) this.inverseHipParent.copy(this.hips.parent.matrixWorld).invert();
    for (const spec of chainSpecs) {
      const start = rig.mappedNodes.get(spec.upper);
      const middle = rig.mappedNodes.get(spec.lower);
      const end = rig.mappedNodes.get(spec.end);
      if (!start || !middle || !end) continue;
      this.chains.push({ spec, start, upperLength: position(start).distanceTo(position(middle)),
        lowerLength: position(middle).distanceTo(position(end)), contact: new FootContact(), weight: 0, lastAnchor: new Vector3() });
    }
    this.scene = scene;
    const left = rig.bones.get('left_upper_arm')?.scenePosition;
    const right = rig.bones.get('right_upper_arm')?.scenePosition;
    const neck = rig.bones.get('neck')?.scenePosition;
    const hip = rig.reference?.hip;
    this.width = left && right ? new Vector3(...left).distanceTo(new Vector3(...right)) : .35;
    this.height = neck && hip ? new Vector3(...neck).distanceTo(new Vector3(...hip)) : .5;
  }

  private readonly scene: Object3D;
  private readonly width: number;
  private readonly height: number;

  reset() {
    this.hips?.position.copy(this.restHip);
    this.rootPosition.set(0, 0, 0);
    this.desiredRoot.set(0, 0, 0);
    this.rootSeen = -Infinity;
    this.lastObservationAt = -Infinity;
    this.lastTracking = null;
    for (const chain of this.chains) {
      chain.contact.clear();
      chain.weight = 0;
    }
  }

  begin(tracking: Tracking | null, reference: MotionReference, options: StabilizationOptions, rigBasis: Quaternion, now: number, dt: number) {
    this.lowerAims.clear();
    this.contactsChanged = tracking !== this.lastTracking;
    if (this.contactsChanged && tracking) this.lastObservationAt = now;
    this.lastTracking = tracking;
    this.inverseDisplay.identity();
    if (this.scene.parent) {
      this.scene.parent.updateWorldMatrix(true, false);
      this.inverseDisplay.copy(this.scene.parent.matrixWorld).invert();
    }
    const hip = tracking?.pose.tracking === 'tracked' ? imageCenter(tracking, 23, 24) : null;
    this.hasRoot = !!(hip && reference.hip);
    if (hip && reference.hip) {
      const dx = (hip.x - reference.hip.x) / reference.imageWidth * this.width;
      const dy = (reference.hip.y - hip.y) / reference.imageHeight * this.height;
      this.rawRoot.set(clamp(dx, -.65, .65), clamp(dy, -.55, .48), 0);
      if (options.rootMotion) {
        const deadzone = (value: number) => Math.sign(value) * Math.max(0, Math.abs(value) - .008);
        this.desiredRoot.set(deadzone(this.rawRoot.x), deadzone(this.rawRoot.y), 0).applyQuaternion(rigBasis);
        this.rootSeen = now;
      }
    }
    if (!options.rootMotion || now - this.rootSeen > 180) this.desiredRoot.set(0, 0, 0);
    const error = this.desiredRoot.clone().sub(this.rootPosition);
    const distance = error.length();
    const alpha = 1 - Math.exp(-dt / (this.hasRoot && options.rootMotion ? .10 : .28));
    this.rootPosition.addScaledVector(error, Math.min(alpha, 2 * dt / Math.max(distance, .001)));
    if (this.hips) {
      const shift = this.rootPosition.clone().applyMatrix4(this.inverseHipParent)
        .sub(new Vector3().applyMatrix4(this.inverseHipParent));
      this.hips.position.copy(this.restHip).add(shift);
    }
    if (!options.ik || !options.footLocking || !this.hasRoot || now - this.lastObservationAt > 250) {
      for (const chain of this.chains) chain.contact.clear();
    }
    return distance > .0005 || (!this.hasRoot && options.rootMotion && now - this.rootSeen <= 180);
  }

  aim(role: BoneName, tracking: Tracking | null, reference: MotionReference, options: StabilizationOptions,
    adapter: Quaternion, rigBasis: Quaternion, orientation: Quaternion | null, now: number, dt: number) {
    if (!options.ik || !tracking) return null;
    const lower = this.lowerAims.get(role);
    if (lower) return lower;
    const chain = this.chains.find(({ spec }) => spec.upper === role);
    if (!chain) return null;
    const { spec, start, upperLength, lowerLength, contact } = chain;
    const [a, b, c] = spec.ids.map((id) => tracking.points.get(id));
    const [a0, b0, c0] = spec.ids.map((id) => reference.points.get(id));
    if (!a || !b || !c || !a0 || !b0 || !c0) {
      contact.clear();
      chain.weight = 0;
      return null;
    }
    const length = upperLength + lowerLength;
    const trackedLength = new Vector3(...a0).distanceTo(new Vector3(...b0)) + new Vector3(...b0).distanceTo(new Vector3(...c0));
    if (trackedLength < .04 || length < .04) return null;
    const scale = length / trackedLength;
    const origin = position(start).applyMatrix4(this.inverseDisplay);
    const trackedStart = new Vector3(...a);
    const target = new Vector3(...c).sub(trackedStart).multiplyScalar(scale).applyQuaternion(adapter).add(origin);
    const leg = 'toe' in spec;
    if (leg && options.footLocking && this.hasRoot) {
      if (this.contactsChanged) {
        const ankle = new Vector3(...c).sub(new Vector3(...c0)).multiplyScalar(scale).applyQuaternion(adapter);
        ankle.applyQuaternion(rigBasis.clone().invert()).add(this.rawRoot);
        const toe = tracking.points.get(spec.toe);
        const toe0 = reference.points.get(spec.toe);
        // A lowered heel with raised toes, or the reverse, is insufficient evidence of a planted foot.
        const level = toe && toe0 && Math.abs((toe[1] - c[1]) - (toe0[1] - c0[1])) * scale < length * .08;
        contact.update(level && tracking.pose.tracking === 'tracked' ? ankle : null, target, now, length);
      }
      if (contact.anchor && origin.distanceTo(contact.anchor) > length * 1.015) contact.clear();
      if (contact.anchor) chain.lastAnchor.copy(contact.anchor);
    }
    const goalWeight = leg && contact.anchor ? 1 : 0;
    chain.weight += (goalWeight - chain.weight) * (1 - Math.exp(-dt / .055));
    if (Math.abs(chain.weight - goalWeight) < .002) chain.weight = goalWeight;
    if (chain.weight > 0) target.lerp(chain.lastAnchor, chain.weight);
    const pole = new Vector3(...b).sub(trackedStart).applyQuaternion(adapter);
    const guide = new Vector3(0, 0, leg ? 1 : -1).applyQuaternion(rigBasis);
    if (orientation) guide.applyQuaternion(orientation);
    const solved = solveTwoBone(origin, target, pole, upperLength, lowerLength, guide, leg ? 2.48 : 2.56);
    if (!solved) return null;
    this.lowerAims.set(spec.lower, solved.end.sub(solved.joint).normalize());
    return solved.joint.sub(origin).normalize();
  }
}
