import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Box3, SkinnedMesh, Vector3 } from 'three';
import { loadAvatar, MAX_AVATAR_BYTES, prepareAvatar } from '../src/three/avatarImport.ts';
import { AVATAR_STABILIZATION } from '../src/three/avatarStabilization.ts';
import { calibratePerformer } from '../src/three/bodyRetarget.ts';

// All variants use the bundled CC0 Quaternius GLB. Node substitutes only the image decoder.
globalThis.self = globalThis;
let closed = 0;
globalThis.createImageBitmap = async (blob) => {
  const bytes = new DataView(await blob.arrayBuffer());
  return { width: bytes.getUint32(16), height: bytes.getUint32(20), close: () => closed++ };
};

const bytes = await readFile(new URL('../src/assets/avatars/superhero-male.glb', import.meta.url));
const end = 20 + bytes.readUInt32LE(12);
const metadata = JSON.parse(bytes.subarray(20, end).toString());
const binary = bytes.subarray(end + 8);
const glb = () => new Uint8Array(bytes).buffer;
const encode = (doc) => new TextEncoder().encode(JSON.stringify(doc)).buffer;
function gltf(update = () => {}) {
  const document = structuredClone(metadata);
  document.buffers[0].uri = 'data:application/octet-stream;base64,' + binary.subarray(0, document.buffers[0].byteLength).toString('base64');
  update(document);
  return encode(document);
}

test('local GLB and self-contained GLTF preserve weighted meshes, textures and the default mapping', async () => {
  for (const [name, file] of [['default.glb', glb()], ['embedded.gltf', gltf()]]) {
    const owner = await loadAvatar(file, name);
    try {
      const avatar = prepareAvatar(owner, true);
      assert.equal(avatar.rig.bones.size, 21);
      assert.equal(avatar.rig.fingers.size, 30);
      assert.ok(avatar.driver);
      let textured = false;
      avatar.scene.traverse((node) => {
        if (node instanceof SkinnedMesh) textured ||= node.material.map?.image.width > 0;
      });
      assert.ok(textured);
    } finally {
      owner.dispose();
    }
  }
});

test('malformed, unrigged, oversized and external-asset imports fail before any network request', async () => {
  let requests = 0;
  const fetch = globalThis.fetch;
  globalThis.fetch = (...args) => { requests++; return fetch(...args); };
  try {
    const invalid = gltf((doc) => { delete doc.skins; });
    const externalBuffer = gltf((doc) => { doc.buffers[0].uri = 'https://example.invalid/body.bin'; });
    const externalImage = gltf((doc) => { doc.images[0].uri = '../texture.png'; });
    const externalBlob = gltf((doc) => { doc.images[0].uri = 'blob:localhost/image'; });
    const cyclic = gltf((doc) => { doc.nodes[0].children = [0]; });
    const geometry = gltf((doc) => { doc.accessors[0].count = 8000001; });
    const oversizedTexture = gltf((doc) => {
      const view = doc.bufferViews[doc.images[0].bufferView];
      const png = Buffer.from(binary.subarray(view.byteOffset, view.byteOffset + view.byteLength));
      png.writeUInt32BE(4096, 16);
      doc.images[0] = { uri: 'data:image/png;base64,' + png.toString('base64') };
    });
    await assert.rejects(loadAvatar(new ArrayBuffer(16), 'bad.glb'), /Invalid GLB/);
    await assert.rejects(loadAvatar(new ArrayBuffer(MAX_AVATAR_BYTES + 1), 'large.glb'), /32 MiB/);
    await assert.rejects(loadAvatar(glb(), 'bad.obj'), /\.glb/);
    await assert.rejects(loadAvatar(invalid, 'unrigged.gltf'), /weighted humanoid/);
    await assert.rejects(loadAvatar(externalBuffer, 'remote.gltf'), /External/);
    await assert.rejects(loadAvatar(externalImage, 'remote.gltf'), /External/);
    await assert.rejects(loadAvatar(externalBlob, 'remote.gltf'), /External/);
    await assert.rejects(loadAvatar(cyclic, 'cycle.gltf'), /node hierarchy/);
    await assert.rejects(loadAvatar(geometry, 'geometry.gltf'), /budget/);
    await assert.rejects(loadAvatar(oversizedTexture, 'texture.gltf'), /2048/);
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = fetch;
  }
});

test('Mixamo and Blender aliases map automatically; UUID corrections respect hierarchy and uniqueness', async () => {
  const owner = await loadAvatar(gltf((doc) => {
    const aliases = { pelvis: 'mixamorig:Hips', spine_01: 'mixamorig:Spine', spine_03: 'mixamorig:Spine2',
      upperarm_l: 'DEF-upper_arm.L', lowerarm_l: 'DEF-forearm.L', hand_l: 'mixamorig:LeftHand',
      thigh_r: 'DEF-thigh.R', calf_r: 'DEF-shin.R', foot_r: 'DEF-foot.R', index_01_l: 'DEF-f_index.01.L',
      upperarm_r: 'UnlabeledUpper', index_02_l: 'CustomFingerMiddle' };
    for (const node of doc.nodes) node.name = aliases[node.name] ?? node.name;
  }), 'aliases.gltf');
  try {
    const incomplete = prepareAvatar(owner, true);
    assert.equal(incomplete.rig.bones.get('hips').name, 'mixamorigHips');
    assert.equal(incomplete.rig.requiredMissing.includes('right_upper_arm'), true);
    assert.equal(incomplete.driver, null);
    const upper = incomplete.rig.choices.find((bone) => bone.name === 'UnlabeledUpper');
    const digit = incomplete.rig.choices.find((bone) => bone.name === 'CustomFingerMiddle');
    const forearm = incomplete.rig.mappedNodes.get('left_forearm');
    const wrong = prepareAvatar(owner, true, { right_upper_arm: forearm.uuid });
    assert.equal(wrong.rig.requiredMissing.includes('right_upper_arm'), true);
    const corrected = prepareAvatar(owner, true, { right_upper_arm: upper.uuid, index_02_l: digit.uuid });
    assert.equal(corrected.rig.requiredMissing.length, 0);
    assert.equal(corrected.rig.bones.size, 21);
    assert.equal(corrected.rig.fingers.size, 30);
    assert.equal(corrected.rig.assigned.get('index_02_l'), digit);
    const duplicate = prepareAvatar(owner, true, { right_upper_arm: upper.uuid, right_forearm: upper.uuid });
    assert.ok(duplicate.rig.requiredMissing.includes('right_forearm'));
    assert.ok(duplicate.rig.issues.some((issue) => issue.includes('already assigned')));
  } finally { owner.dispose(); }
});

test('a rotated small A-pose rig with different proportions and no mapped fingers still retargets its body', async () => {
  const owner = await loadAvatar(gltf((doc) => {
    for (const node of doc.nodes) {
      if (/^(thumb|index|middle|ring|pinky)_/.test(node.name)) node.name = 'Unmapped' + node.name;
      if (['ball_l', 'ball_r', 'neck_01', 'spine_03'].includes(node.name)) node.name = 'Unmapped' + node.name;
    }
  }), 'body.gltf');
  try {
    owner.scene.rotation.set(Math.PI / 2, 0, 0);
    owner.scene.scale.setScalar(.5);
    const left = owner.scene.getObjectByName('upperarm_l');
    left.rotateZ(.25);
    const forearm = owner.scene.getObjectByName('lowerarm_l');
    forearm.position.multiplyScalar(1.15);
    owner.scene.updateMatrixWorld(true);
    owner.scene.traverse((node) => { if (node instanceof SkinnedMesh) node.skeleton.calculateInverses(); });
    const avatar = prepareAvatar(owner, true);
    assert.ok(avatar.driver);
    assert.equal(avatar.rig.capabilities.hands, false);
    assert.equal(avatar.rig.fingers.size, 0);
    assert.equal(avatar.rig.capabilities.footLocking, true);
    assert.ok(Math.abs(new Box3().setFromObject(avatar.scene, true).min.y * avatar.scale + avatar.offset[1]) < 1e-7);
    const calibration = {
      0: [0,.7,.1], 7: [.08,.7,0], 8: [-.08,.7,0], 11: [.2,.5,0], 12: [-.2,.5,0],
      13: [.23,.25,0], 14: [-.23,.25,0], 15: [.24,0,0], 16: [-.24,0,0],
      23: [.12,0,0], 24: [-.12,0,0], 25: [.12,-.4,0], 26: [-.12,-.4,0], 27: [.12,-.8,0], 28: [-.12,-.8,0],
    };
    const packet = (override = {}) => ({ tracking: 'tracked', session_id: 'same-session', hands: {},
      smoothing: { enabled: false }, body: Object.entries({...calibration, ...override}).map(([id, canonical]) =>
        ({ id: +id, canonical, valid: true, visibility: .98 })) });
    const reference = calibratePerformer(packet());
    const swing = packet({13: [.38,.55,-.04],15: [.48,.75,.1]});
    const rest = left.quaternion.clone().normalize();
    const length = left.getWorldPosition(new Vector3()).distanceTo(forearm.getWorldPosition(new Vector3()));
    for (let i = 0; i < 55; i++) avatar.driver.step(swing, reference, i * 16, .016, false, AVATAR_STABILIZATION);
    assert.ok(left.quaternion.angleTo(rest) > .2);
    assert.ok(Math.abs(left.getWorldPosition(new Vector3()).distanceTo(forearm.getWorldPosition(new Vector3())) - length) < 1e-6);
  } finally { owner.dispose(); }
});

test('switching releases every old geometry, material, texture and decoded image exactly once', async () => {
  const start = closed;
  const first = await loadAvatar(glb(), 'first.glb');
  const second = await loadAvatar(glb(), 'replacement.glb');
  const counts = new Map();
  first.scene.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    for (const resource of [node.geometry, node.material, node.material.map].filter(Boolean)) {
      if (counts.has(resource)) continue;
      counts.set(resource, 0);
      resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
    }
  });
  first.dispose();
  first.dispose();
  assert.ok(counts.size > 3 && [...counts.values()].every((count) => count === 1));
  assert.equal(closed - start, metadata.images.length);
  assert.ok(prepareAvatar(second, false).driver);
  second.dispose();
  assert.equal(closed - start, metadata.images.length * 2);
});

test('normalized root travel and limb retargeting are independent of exported avatar units', async () => {
  const neutral = { 0:[0,.7,.1], 7:[.08,.7,0], 8:[-.08,.7,0], 11:[.2,.5,0], 12:[-.2,.5,0],
    13:[.23,.25,0], 14:[-.23,.25,0], 15:[.24,0,0], 16:[-.24,0,0],
    23:[.12,0,0], 24:[-.12,0,0], 25:[.12,-.4,0], 26:[-.12,-.4,0], 27:[.12,-.8,0], 28:[-.12,-.8,0] };
  const images = { 11:[.6,.35,0], 12:[.4,.35,0], 23:[.55,.6,0], 24:[.45,.6,0] };
  const packet = (delta, changes = {}) => ({ tracking: 'tracked', session_id: 'same-camera', hands: {},
    smoothing: { enabled: false }, body: Object.entries({ ...neutral, ...changes }).map(([id, canonical]) => ({
      id: +id, canonical, valid: true, visibility: .98,
      image: images[id] ? [images[id][0], images[id][1] + delta, 0] : null,
    })) });
  const reference = calibratePerformer(packet(0));
  const move = packet(-.18, { 25: [.12, -.17, .3], 27: [.12, -.5, .44] });
  const results = [];
  for (const units of [.007, 120]) {
    const owner = await loadAvatar(glb(), 'scaled.glb');
    try {
      owner.scene.scale.setScalar(units);
      const { driver, rig } = prepareAvatar(owner, true);
      const hips = rig.mappedNodes.get('hips');
      const foot = rig.mappedNodes.get('left_foot');
      const initialHeight = hips.getWorldPosition(new Vector3()).y;
      for (let i = 0; i < 60; i++) driver.step(move, reference, i * 16, .016, false, AVATAR_STABILIZATION);
      results.push([hips.getWorldPosition(new Vector3()).y - initialHeight,
        foot.getWorldPosition(new Vector3()).sub(hips.getWorldPosition(new Vector3()))]);
    } finally { owner.dispose(); }
  }
  assert.ok(results[0][0] > .18);
  assert.ok(Math.abs(results[0][0] - results[1][0]) < .002);
  assert.ok(results[0][1].distanceTo(results[1][1]) < .002);
});
