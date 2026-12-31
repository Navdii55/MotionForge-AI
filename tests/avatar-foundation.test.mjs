import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Group, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AVATAR_BODY_MAP, canonicalPointInRig, inspectAvatarRig, trackingAnchor } from '../src/three/avatarRig.ts';
import { BodyRetargeter, calibratePerformer } from '../src/three/bodyRetarget.ts';
import { AVATAR_STABILIZATION, FootContact, solveTwoBone } from '../src/three/avatarStabilization.ts';

// Image decoding belongs to the browser; this test loads the actual scene and skin on Node.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 512, height: 512, close() {} });
const bytes = await readFile(new URL('../src/assets/avatars/superhero-male.glb', import.meta.url));
const load = () => new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');

test('the bundled GLB has weighted geometry and maps all 21 body roles in its rest hierarchy', async () => {
  const { scene, animations } = await load();
  const rig = inspectAvatarRig(scene);
  assert.deepEqual(rig.issues, []);
  assert.equal(rig.bones.size, 21);
  assert.equal(rig.skinJointCount, 65);
  assert.equal(rig.bones.get('chest').parent, 'spine_02');
  assert.equal(rig.bones.get('left_hand').parent, 'lowerarm_l');
  assert.ok(rig.links.length > 0 && rig.links.length % 6 === 0);
  assert.equal(animations.length, 0);
  assert.deepEqual(canonicalPointInRig([0, 0, 0], rig.reference), rig.reference.hip);
});

test('a forearm rotation deforms the bundled skin', async () => {
  const { scene } = await load();
  const arm = scene.getObjectByName('lowerarm_l');
  let checked = false;
  scene.traverse((node) => {
    if (!(node instanceof SkinnedMesh) || checked) return;
    const boneId = node.skeleton.bones.indexOf(arm);
    if (boneId < 0) return;
    const indices = node.geometry.getAttribute('skinIndex');
    const weights = node.geometry.getAttribute('skinWeight');
    for (let vertex = 0; vertex < indices.count; vertex++) {
      if (indices.getX(vertex) !== boneId || weights.getX(vertex) < .5) continue;
      const before = node.getVertexPosition(vertex, new Vector3());
      arm.rotateZ(.3);
      scene.updateMatrixWorld(true);
      const after = node.getVertexPosition(vertex, new Vector3());
      assert.ok(before.distanceTo(after) > .001);
      checked = true;
      break;
    }
  });
  assert.ok(checked, 'the forearm has weighted vertices');
});

test('canonical-to-rig conversion preserves metric distance and handedness through a rotated rest rig', async () => {
  const { scene } = await load();
  scene.rotation.y = Math.PI / 2;
  const { reference, bones } = inspectAvatarRig(scene);
  assert.ok(reference);
  const hip = new Vector3(...reference.hip);
  const axis = (point) => new Vector3(...canonicalPointInRig(point, reference)).sub(hip);
  const x = axis([1, 0, 0]), y = axis([0, 1, 0]), z = axis([0, 0, 1]);
  assert.ok(Math.abs(x.length() - 1) < 1e-6);
  assert.ok(x.clone().cross(y).distanceTo(z) < 1e-6);
  const sides = new Vector3(...bones.get('left_thigh').scenePosition)
    .sub(new Vector3(...bones.get('right_thigh').scenePosition));
  const feet = new Vector3(...bones.get('left_toe').scenePosition)
    .sub(new Vector3(...bones.get('left_foot').scenePosition));
  assert.ok(x.dot(sides) > 0 && z.dot(feet) > 0);
});

test('mapping reports a missing or misplaced bone and rejects an unskinned group', async () => {
  const { scene } = await load();
  const wrong = structuredClone(AVATAR_BODY_MAP);
  wrong.left_hand.node = 'hand_r';
  scene.getObjectByName('ball_r').name = 'disabled-toe';
  const rig = inspectAvatarRig(scene, wrong);
  assert.ok(rig.issues.some((text) => text.includes('Left Hand') && text.includes('hierarchy')));
  assert.ok(rig.issues.some((text) => text.includes('Right Toe') && text.includes('missing')));
  assert.ok(inspectAvatarRig(new Group()).issues.includes('No weighted skin was found.'));
});

test('tracking anchors resolve by ID, interpolate the torso and preserve missing observations', () => {
  const joints = new Map([[24, [-1, 0, 0]], [11, [1, 3, 0]], [23, [1, 0, 0]],
    [15, [2, 1, 0]], [12, [-1, 3, 0]], [16, null]]);
  assert.deepEqual(trackingAnchor('spine', joints), [0, 1, 0]);
  assert.deepEqual(trackingAnchor('chest', joints), [0, 2, 0]);
  assert.deepEqual(trackingAnchor('left_hand', joints), [2, 1, 0]);
  assert.equal(trackingAnchor('right_hand', joints), null);
  assert.equal(trackingAnchor('head', joints), null);
});

const neutral = {
  0: [0, .72, .11], 7: [.08, .7, 0], 8: [-.08, .7, 0],
  11: [.20, .48, 0], 12: [-.20, .48, 0], 13: [.24, .22, 0], 14: [-.24, .22, 0],
  15: [.25, -.02, 0], 16: [-.25, -.02, 0], 17: [.26, -.1, -.01], 19: [.24, -.1, .01],
  18: [-.26, -.1, -.01], 20: [-.24, -.1, .01],
  23: [.12, 0, 0], 24: [-.12, 0, 0], 25: [.12, -.4, 0], 26: [-.12, -.4, 0],
  27: [.12, -.8, 0], 28: [-.12, -.8, 0], 31: [.12, -.86, .15], 32: [-.12, -.86, .15],
};
function pose(changes = {}, { session = 'first', tracking = 'tracked', dim = [] } = {}) {
  return { session_id: session, tracking, smoothing: { enabled: false },
    body: Object.entries({ ...neutral, ...changes }).reverse().map(([id, canonical]) =>
      ({ id: Number(id), valid: true, canonical, visibility: dim.includes(Number(id)) ? .2 : .95, presence: .95 })) };
}

test('performer calibration rejects bent limbs, side poses, invalid or low-confidence observations', () => {
  assert.ok(calibratePerformer(pose()));
  assert.equal(calibratePerformer(pose({ 13: [.4, .55, 0] })), null);
  assert.equal(calibratePerformer(pose({ 0: [0, .72, -.11] })), null);
  assert.equal(calibratePerformer(pose({ 25: [NaN, 0, 0] })), null);
  assert.equal(calibratePerformer(pose({}, { dim: [28] })), null);
  assert.equal(calibratePerformer(pose({}, { tracking: 'low_confidence' })), null);
});

test('the skinned rig follows anatomical arm raises, elbow bends, squat and leg lift without changing proportions', async () => {
  const { scene } = await load();
  scene.rotation.y = .4;
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const reference = calibratePerformer(pose());
  const display = new Group();
  display.scale.setScalar(1.7);
  display.rotation.y = .65;
  display.add(scene);
  let time = 0;
  const drive = (packet, frames = 42) => {
    for (let i = 0; i < frames; i++) driver.step(packet, reference, time += 16, .016);
  };
  const conversion = display.quaternion.clone().multiply(new Quaternion(...rig.reference.canonicalToRig));
  const at = (role) => rig.mappedNodes.get(role).getWorldPosition(new Vector3());
  const aligned = (from, to, expected) => {
    const actual = at(to).sub(at(from)).normalize();
    assert.ok(actual.dot(new Vector3(...expected).normalize().applyQuaternion(conversion)) > .98, from);
  };
  const locals = [...rig.mappedNodes.values()].map((bone) => bone.position.toArray());
  drive(pose());
  aligned('right_upper_arm', 'right_forearm', [0, -1, 0]);
  drive(pose({ 13: [.47, .52, 0], 15: [.47, .77, .03] }));
  aligned('left_upper_arm', 'left_forearm', [.27, .04, 0]);
  aligned('left_forearm', 'left_hand', [0, .25, .03]);
  aligned('right_upper_arm', 'right_forearm', [0, -1, 0]);
  drive(pose({ 14: [-.47, .52, 0], 16: [-.47, .77, .03] }));
  aligned('right_upper_arm', 'right_forearm', [-.27, .04, 0]);
  aligned('right_forearm', 'right_hand', [0, .25, .03]);
  aligned('left_upper_arm', 'left_forearm', [0, -1, 0]);
  drive(pose({ 25: [.12, -.24, .31], 26: [-.12, -.24, .31], 27: [.12, -.62, .14], 28: [-.12, -.62, .14] }));
  aligned('left_thigh', 'left_shin', [0, -.24, .31]);
  aligned('right_shin', 'right_foot', [0, -.38, -.17]);
  drive(pose({ 25: [.12, -.02, .4], 27: [.12, -.4, .47], 31: [.12, -.42, .63] }));
  aligned('left_thigh', 'left_shin', [0, -.02, .4]);
  aligned('left_foot', 'left_toe', [0, -.02, .16]);
  aligned('right_thigh', 'right_shin', [0, -1, 0]);
  assert.deepEqual([...rig.mappedNodes.values()].map((bone) => bone.position.toArray()), locals);
  assert.ok([...rig.mappedNodes.values()].every((bone) => Math.abs(bone.quaternion.lengthSq() - 1) < 1e-6));
});

test('partial confidence loss holds briefly, then eases to rest; a replacement session cannot drive the rig', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const reference = calibratePerformer(pose());
  const raised = pose({ 13: [.35, .69, 0], 15: [.35, .85, .12] });
  const arm = rig.mappedNodes.get('left_upper_arm');
  const rest = arm.quaternion.clone();
  let time = 0;
  const drive = (packet, count) => {
    for (let i = 0; i < count; i++) driver.step(packet, reference, time += 16, .016);
  };
  drive(raised, 44);
  const beforeLoss = arm.quaternion.clone();
  assert.ok(rest.angleTo(beforeLoss) > .3);
  drive(pose({}, { dim: [13] }), 3);
  assert.ok(beforeLoss.angleTo(arm.quaternion) < .01);
  drive(pose({}, { tracking: 'no_person' }), 42);
  assert.ok(rest.angleTo(arm.quaternion) < .01);
  drive({ ...raised, session_id: 'replacement' }, 44);
  assert.ok(rest.angleTo(arm.quaternion) < .01);
  drive(raised, 44);
  assert.ok(beforeLoss.angleTo(arm.quaternion) < .01);
  driver.reset();
  assert.deepEqual(arm.quaternion.toArray(), rest.toArray());
});

test('pelvis and chest follow a stabilized body turn without double-applying parent yaw', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const reference = calibratePerformer(pose());
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), .42);
  const turn = pose();
  turn.smoothing.enabled = true;
  for (const joint of turn.body) joint.stabilized = new Vector3(...joint.canonical).applyQuaternion(yaw).toArray();
  const basis = new Quaternion(...rig.reference.canonicalToRig);
  const delta = basis.clone().multiply(yaw).multiply(basis.clone().invert());
  const expected = ['hips', 'chest', 'head'].map((role) => {
    const bone = rig.mappedNodes.get(role);
    return [bone, delta.clone().multiply(bone.getWorldQuaternion(new Quaternion())).normalize()];
  });
  for (let i = 0; i < 48; i++) driver.step(turn, reference, i * 16, .016);
  for (const [bone, rotation] of expected) {
    assert.ok(bone.getWorldQuaternion(new Quaternion()).normalize().angleTo(rotation) < .015, bone.name);
  }
});

const degrees = (n) => n * Math.PI / 180;
const open = [0, 0, 0];
const curl = [57, 114, 158];

function handPacket(side, { bends = {}, spreads = {}, wristRotation = new Quaternion(), missing = [], score = .96 } = {}) {
  const sign = side === 'left' ? 1 : -1;
  const points = [[0, new Vector3()]];
  const names = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  for (const [index, digit] of names.entries()) {
    const base = new Vector3([.031, .031, 0, -.019, -.033][index] * sign, [.021, .071, .08, .076, .061][index], 0);
    points.push([index * 4 + 1, base.clone()]);
    for (const [segment, length] of [.028, .021, .016].entries()) {
      const flex = degrees(bends[digit]?.[segment] ?? 0);
      const spread = degrees((spreads[digit] ?? 0) + (digit === 'thumb' ? 35 : 0));
      base.add(new Vector3(sign * Math.sin(spread) * Math.cos(flex), Math.cos(spread) * Math.cos(flex), Math.sin(flex)).multiplyScalar(length));
      points.push([index * 4 + segment + 2, base.clone()]);
    }
  }
  const wrist = new Vector3(...neutral[side === 'left' ? 15 : 16]);
  const down = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
  return { seq: 1, t_ms: 100, body_wrist_id: side === 'left' ? 15 : 16, handedness_score: score,
    model_handedness: side === 'left' ? 'Right' : 'Left',
    landmarks: points.filter(([id]) => !missing.includes(id)).reverse().map(([id, value]) => ({
      id, valid: true, canonical: value.applyQuaternion(down).applyQuaternion(wristRotation).add(wrist).toArray(),
    })) };
}

function handsPose(left, right, changes = {}) {
  return { ...pose(changes), seq: 1, t_ms: 100, hands: {
    left: left === null ? null : handPacket('left', left),
    right: right === null ? null : handPacket('right', right),
  } };
}

test('the bundled skin maps 15 actuated phalanges and five tip endpoints per hand', async () => {
  const { scene } = await load();
  const { fingers, fingerIssues, mappedNodes } = inspectAvatarRig(scene);
  assert.deepEqual(fingerIssues, []);
  assert.equal(fingers.size, 30);
  for (const suffix of ['l', 'r']) {
    const wrist = mappedNodes.get(suffix === 'l' ? 'left_hand' : 'right_hand');
    for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      assert.equal(fingers.get(`${digit}_01_${suffix}`).bone.parent, wrist);
      assert.equal(fingers.get(`${digit}_03_${suffix}`).tip.name, `${digit}_04_leaf_${suffix}`);
    }
  }
});

test('open palms, fists, index point, peace, thumbs up and isolated fingers drive both anatomical sides', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const neutralPose = handsPose({}, {});
  const reference = calibratePerformer(neutralPose);
  assert.equal(reference.hands.left.size, 15);
  assert.equal(reference.hands.right.size, 15);
  const rest = new Map([...rig.fingers].map(([name, { bone }]) => [name, bone.quaternion.clone().normalize()]));
  const positions = [...rig.fingers.values()].map(({ bone, tip }) => [bone.position.toArray(), tip.position.toArray()]);
  let now = 0;
  const drive = (packet, enabled = true, steps = 44) => {
    for (let i = 0; i < steps; i++) driver.step(packet, reference, now += 16, .016, enabled);
  };
  const flex = (digit, side, segment = '02') => {
    const node = `${digit}_${segment}_${side}`;
    return rig.fingers.get(node).bone.quaternion.clone().normalize().angleTo(rest.get(node));
  };
  const all = Object.fromEntries(['thumb', 'index', 'middle', 'ring', 'pinky'].map((digit) => [digit, curl]));
  drive(neutralPose);
  assert.ok(flex('index', 'l') < .01);
  drive(handsPose({ bends: all }, { bends: { ...all, index: open } }));
  assert.ok(flex('index', 'l') > .7 && flex('index', 'r') < .01);
  assert.ok(flex('ring', 'l') > .7 && flex('ring', 'r') > .7);
  drive(handsPose({ bends: { ...all, index: open, middle: open }, spreads: { index: 16, middle: -12 } },
    { bends: { ...all, thumb: open }, spreads: { thumb: 25 } }));
  assert.ok(flex('index', 'l') < .01 && flex('middle', 'l') < .01 && flex('pinky', 'l') > .7);
  assert.ok(flex('index', 'l', '01') > .15);
  assert.ok(flex('thumb', 'r') < .01 && flex('thumb', 'r', '01') > .2 && flex('middle', 'r') > .7);
  drive(handsPose({ bends: { ring: curl } }, {}));
  assert.ok(flex('ring', 'l') > .7 && flex('middle', 'l') < .01 && flex('ring', 'r') < .01);
  drive(handsPose({ bends: { ring: curl } }, {}), false);
  assert.ok(flex('ring', 'l') < .01);
  assert.deepEqual([...rig.fingers.values()].map(({ bone, tip }) => [bone.position.toArray(), tip.position.toArray()]), positions);
  assert.ok([...rig.fingers.values()].every(({ bone }) => Math.abs(bone.quaternion.lengthSq() - 1) < 1e-5));
});

test('wrist rotation and temporary hand loss stay independent of body tracking and the other hand', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const reference = calibratePerformer(handsPose({}, {}));
  const wrist = rig.mappedNodes.get('left_hand');
  const arm = rig.mappedNodes.get('left_upper_arm');
  const left = rig.fingers.get('index_02_l').bone;
  const right = rig.fingers.get('index_02_r').bone;
  const rest = left.quaternion.clone().normalize();
  const rightRest = right.quaternion.clone().normalize();
  let now = 0;
  const drive = (p, steps = 44) => {
    for (let i = 0; i < steps; i++) driver.step(p, reference, now += 16, .016, true);
  };
  const curlWrist = { bends: { index: curl } };
  drive(handsPose(curlWrist, curlWrist));
  const armDown = arm.quaternion.clone().normalize();
  const neutralWrist = wrist.getWorldQuaternion(new Quaternion()).normalize();
  const wristRotation = new Quaternion().setFromAxisAngle(new Vector3(0, -1, 0), .62);
  drive(handsPose({ ...curlWrist, wristRotation }, curlWrist));
  assert.ok(wrist.getWorldQuaternion(new Quaternion()).normalize().angleTo(neutralWrist) > .44);
  assert.ok(left.quaternion.angleTo(rest) > .7);
  drive(handsPose(null, curlWrist), 4);
  assert.ok(left.quaternion.angleTo(rest) > .7);
  const armRaised = { 13: [.47, .52, 0], 15: [.47, .77, .03] };
  drive(handsPose({ ...curlWrist, score: .2 }, curlWrist, armRaised));
  assert.ok(left.quaternion.clone().normalize().angleTo(rest) < .01);
  assert.ok(right.quaternion.angleTo(rightRest) > .7);
  assert.ok(arm.quaternion.angleTo(armDown) > .4);
  drive(handsPose(curlWrist, curlWrist));
  assert.ok(left.quaternion.angleTo(rest) > .7);
});

test('hand calibration and updates reject folded, incomplete or stale hand observations', () => {
  const fixture = handsPose({ bends: { index: curl } }, { missing: [20] });
  assert.deepEqual(calibratePerformer(fixture).hands, {});
  const stale = handsPose({}, {});
  stale.hands.left.t_ms--;
  stale.hands.right.body_wrist_id = 15;
  assert.deepEqual(calibratePerformer(stale).hands, {});
  const one = handsPose({}, null);
  assert.deepEqual(Object.keys(calibratePerformer(one).hands), ['left']);
});

test('two-bone IK preserves both lengths and bounds straight, reversed and unreachable hinges', () => {
  const start = new Vector3();
  const guide = new Vector3(0, 0, 1);
  for (const [upper, lower, limit] of [[.28, .25, 2.56], [.45, .41, 2.48]]) {
    const target = new Vector3(0, -.44, .06);
    const ordinary = solveTwoBone(start, target, new Vector3(0, 0, .3), upper, lower, guide, limit);
    const reversed = solveTwoBone(start, target, new Vector3(0, 0, -.3), upper, lower, guide, limit);
    for (const solved of [ordinary, reversed]) {
      assert.ok(solved.joint.z > .05);
      assert.ok(solved.end.distanceTo(target) < 1e-7);
      assert.ok(Math.abs(solved.joint.length() - upper) < 1e-7);
      assert.ok(Math.abs(solved.end.distanceTo(solved.joint) - lower) < 1e-7);
    }
    const far = solveTwoBone(start, new Vector3(0, -4, 0), guide, upper, lower, guide, limit);
    assert.ok(far.end.length() < upper + lower && far.end.length() > upper + lower - .002);
    const near = solveTwoBone(start, new Vector3(0, -.01, 0), guide, upper, lower, guide, limit);
    const bend = near.joint.angleTo(near.end.clone().sub(near.joint));
    assert.ok(Math.abs(bend - limit) < 1e-6);
  }
  assert.equal(solveTwoBone(start, start, guide, .4, .4, guide, 2.48), null);
});

test('contact requires a stationary floor observation and releases for slow steps, jumps, or tracking gaps', () => {
  const foot = new FootContact();
  const aim = new Vector3(.2, -.9, 0);
  for (let t = 0; t <= 125; t += 25) foot.update(new Vector3(0, .17, 0), aim, t, 1);
  assert.equal(foot.anchor, null);
  for (let t = 150; t <= 350; t += 25) foot.update(new Vector3(0, 0, 0), aim, t, 1);
  assert.ok(foot.anchor.equals(aim));
  for (let i = 1; i <= 12; i++) foot.update(new Vector3(i * .009, 0, 0), aim, 350 + i * 40, 1);
  assert.equal(foot.anchor, null);
  for (let t = 850; t <= 1050; t += 25) foot.update(new Vector3(), aim, t, 1);
  assert.ok(foot.anchor);
  foot.update(new Vector3(0, .19, 0), aim, 1075, 1);
  assert.equal(foot.anchor, null);
  for (let t = 1100; t <= 1300; t += 25) foot.update(new Vector3(), aim, t, 1);
  assert.ok(foot.anchor);
  foot.update(null, aim, 1325, 1);
  assert.equal(foot.anchor, null);
  foot.update(new Vector3(), aim, 1750, 1);
  assert.equal(foot.anchor, null);
});

function withProjection(packet, dx = 0, dy = 0) {
  const image = { 11: [.6, .33, 0], 12: [.4, .33, 0], 23: [.55, .57, 0], 24: [.45, .57, 0] };
  for (const joint of packet.body) {
    const point = image[joint.id];
    if (point) joint.image = [point[0] + dx, point[1] + dy, 0];
  }
  return packet;
}

test('the avatar root follows calibrated squat, jump and lateral cues and returns gradually after loss', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const hips = rig.mappedNodes.get('hips');
  const base = hips.getWorldPosition(new Vector3());
  const basis = new Quaternion(...rig.reference.canonicalToRig);
  const delta = () => hips.getWorldPosition(new Vector3()).sub(base).applyQuaternion(basis.clone().invert());
  const reference = calibratePerformer(withProjection(pose()));
  let now = 0;
  const run = (packet, count = 42, options = AVATAR_STABILIZATION) => {
    for (let i = 0; i < count; i++) driver.step(packet, reference, now += 16, .016, false, options);
  };
  const squat = withProjection(pose({ 25: [.12, -.24, .31], 26: [-.12, -.24, .31], 27: [.12, -.62, .14],
    28: [-.12, -.62, .14], 31: [.12, -.68, .29], 32: [-.12, -.68, .29] }), 0, .10);
  run(squat);
  assert.ok(delta().y < -.12);
  const jump = withProjection(pose(), .09, -.12);
  run(jump);
  const high = delta();
  assert.ok(high.y > .13 && high.x > .10 && Math.abs(high.z) < 1e-6);
  run(null, 5);
  assert.ok(delta().distanceTo(high) < .015);
  run(null, 18);
  assert.ok(delta().y > .02 && delta().y < high.y);
  run(jump, 50);
  assert.ok(delta().distanceTo(high) < .015);
  run(jump, 110, { ...AVATAR_STABILIZATION, rootMotion: false });
  assert.ok(delta().length() < .005);
});

test('integrated IK bends rig limbs, reduces planted foot drift and retains finger retargeting', async () => {
  const { scene } = await load();
  const rig = inspectAvatarRig(scene);
  const driver = new BodyRetargeter(scene, rig);
  const reference = calibratePerformer(withProjection(handsPose({}, {})));
  const at = (role) => rig.mappedNodes.get(role).getWorldPosition(new Vector3());
  const foot = () => at('left_foot');
  const angle = (a, b, c) => at(b).sub(at(a)).angleTo(at(c).sub(at(b)));
  const legLength = at('left_thigh').distanceTo(at('left_shin')) + at('left_shin').distanceTo(foot());
  let now = 0;
  const run = (packet, count = 40, options = AVATAR_STABILIZATION) => {
    for (let i = 0; i < count; i++) driver.step({ ...packet }, reference, now += 20, .02, true, options);
  };
  run(withProjection(handsPose({}, {})));
  const planted = foot();
  const drift = withProjection(handsPose({}, {}, { 27: [.148, -.795, .022], 31: [.148, -.855, .172] }));
  for (let i = 1; i <= 16; i++) {
    const t = i / 16;
    run(withProjection(handsPose({}, {}, { 27: [.12 + .028 * t, -.8 + .005 * t, .022 * t],
      31: [.12 + .028 * t, -.86 + .005 * t, .15 + .022 * t] })), 1);
  }
  run(drift, 12);
  assert.ok(foot().distanceTo(planted) < .013);
  run(drift, 28, { ...AVATAR_STABILIZATION, footLocking: false });
  assert.ok(foot().distanceTo(planted) > .018);
  const raised = withProjection(handsPose({ bends: { index: curl } }, {}, {
    13: [.37, .57, -.13], 15: [.44, .73, .02], 25: [.12, -.18, .31], 27: [.12, -.49, .4], 31: [.12, -.55, .55],
  }));
  run(raised);
  assert.ok(angle('left_upper_arm', 'left_forearm', 'left_hand') > .4);
  assert.ok(foot().distanceTo(planted) > .15);
  assert.ok(angle('left_thigh', 'left_shin', 'left_foot') > .35);
  assert.ok(Math.abs(at('left_thigh').distanceTo(at('left_shin')) + at('left_shin').distanceTo(foot()) - legLength) < 1e-6);
  const finger = rig.fingers.get('index_02_l');
  assert.ok(finger.bone.quaternion.angleTo(new Quaternion(...finger.localRotation).normalize()) > .7);
});
