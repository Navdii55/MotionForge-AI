import type { PoseLandmark, Vec3Tuple } from '../types/motion';

export function indexLandmarks(landmarks: readonly PoseLandmark[]): Map<number, PoseLandmark> {
  return new Map(landmarks.map((landmark) => [landmark.id, landmark]));
}

export function validWorld(landmark: PoseLandmark | undefined): Vec3Tuple | null {
  return landmark?.valid && landmark.world?.every(Number.isFinite) ? landmark.world : null;
}

export function hipMidpoint(landmarks: readonly PoseLandmark[]): Vec3Tuple | null {
  const byId = indexLandmarks(landmarks);
  const left = validWorld(byId.get(23));
  const right = validWorld(byId.get(24));
  if (!left || !right) return null;
  return [left[0] * .5 + right[0] * .5, left[1] * .5 + right[1] * .5, left[2] * .5 + right[2] * .5];
}
