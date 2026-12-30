import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Group, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AVATAR_BODY_MAP, canonicalPointInRig, inspectAvatarRig, trackingAnchor } from '../src/three/avatarRig.ts';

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
