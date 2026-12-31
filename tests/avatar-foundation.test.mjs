import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Group, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AVATAR_BODY_MAP, canonicalPointInRig, inspectAvatarRig, trackingAnchor } from '../src/three/avatarRig.ts';
import { BodyRetargeter, calibratePerformer } from '../src/three/bodyRetarget.ts';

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
