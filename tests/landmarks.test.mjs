import assert from 'node:assert/strict';
import test from 'node:test';
import { validateWsServerMessage } from '../src/services/wsValidation.ts';
import { computeJointAngles, getTemporallySmoothedFrame, interpolateMotionFrames } from '../src/utils/kinematics.ts';
import { hipMidpoint } from '../src/utils/landmarks.ts';

function joint(id, world, valid = true) {
  return { id, name: `joint_${id}`, image: null, world, valid, confidence: .9 };
}

const ordered = [joint(11, [1, 1, 0]), joint(13, [0, 1, 0]), joint(15, [0, 0, 0]),
  joint(23, [1, 0, 0]), joint(24, [-1, 0, 0])];
const shuffled = [ordered[4], ordered[2], ordered[0], ordered[3], ordered[1]];

test('sparse and reordered v1 packets retain anatomical hips and elbow angles', () => {
  const packet = {
    type: 'pose', schema_version: 1, session_id: 'test', seq: 1, t_ms: 33, tracking: 'tracked',
    source: 'live', coordinate_system: 'RH_Y_UP_HIP_RELATIVE', landmarks: shuffled, rotations: {},
    metrics: { inference_ms: 12 },
  };
  const parsed = validateWsServerMessage(packet);
  assert.ok(parsed.ok);
  assert.deepEqual(hipMidpoint(parsed.message.landmarks), [0, 0, 0]);
  assert.equal(computeJointAngles(parsed.message.landmarks).left_elbow, 90);
  assert.equal(computeJointAngles(parsed.message.landmarks).right_elbow, null);
  assert.equal(hipMidpoint(shuffled.filter(({ id }) => id !== 24)), null);
  assert.equal(computeJointAngles([joint(11, [0, 1, 0], false), ...ordered.slice(1)]).left_elbow, null);
  assert.equal(validateWsServerMessage({ ...packet, landmarks: [...shuffled, shuffled[0]] }).ok, false);
});

function frame(landmarks, seq = 0) {
  return {
    seq, t_ms: seq * 33, source: 'preview', tracking: 'tracked', coordinate_system: 'RH_Y_UP_HIP_RELATIVE',
    root_position: [0, 0, 0], landmarks, rotations: {},
    joint_angles_deg: computeJointAngles(landmarks), metrics: { inference_ms: 0, confidence_avg: .9 },
  };
}

test('existing playback interpolation and smoothing pair landmarks by ID', () => {
  const first = frame(ordered);
  const orderedSecond = frame(ordered.map(({ id, world }) => joint(id, [world[0] + 1, world[1], world[2]])), 1);
  const reorderedSecond = frame([...orderedSecond.landmarks].reverse(), 1);
  assert.deepEqual(interpolateMotionFrames(first, reorderedSecond, .5), interpolateMotionFrames(first, orderedSecond, .5));
  assert.deepEqual(getTemporallySmoothedFrame([reorderedSecond, first], 1, .4),
    getTemporallySmoothedFrame([orderedSecond, first], 1, .4));
  const missing = frame(reorderedSecond.landmarks.filter(({ id }) => id !== 15), 1);
  assert.equal(interpolateMotionFrames(first, missing, .5).joint_angles_deg.left_elbow, null);
});
