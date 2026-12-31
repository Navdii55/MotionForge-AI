import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier.startsWith('@/')) specifier = new URL('../' + specifier.slice(2), import.meta.url).href;
    if (!specifier.endsWith('.ts') && (specifier.startsWith('.') || specifier.startsWith('file:'))) {
      const url = new URL(specifier + '.ts', ctx.parentURL);
      if (existsSync(fileURLToPath(url))) specifier = url.href;
    }
    return next(specifier, ctx);
  },
});
const local = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key) => local.get(key) ?? null,
  setItem: (key, value) => local.set(key, value),
  removeItem: (key) => local.delete(key),
}, configurable: true });
globalThis.window = { localStorage: globalThis.localStorage };
const { backendEndpoint, MotionForgeApiClient } = await import('../src/services/apiClient.ts');
const { PoseWebSocketService } = await import('../src/services/poseSocket.ts');
const { parseTrackingMessage, canStartTracking, isTrackingStatus } = await import('../src/services/trackingValidation.ts');
const { appendSample, liveFrames } = await import('../src/services/liveCapture.ts');
const { useStudioStore } = await import('../src/stores/useStudioStore.ts');
const { defaultTracking } = await import('../src/types/tracking.ts');

const session = '316081e6-9081-42c5-b73e-d74f8cf06f10';
const other = '416081e6-9081-42c5-b73e-d74f8cf06f10';
const health = {
  status: 'ok', version: '0.1.0',
  engine: { available: true, streaming_ready: true, worker_state: 'IDLE', transports: ['websocket', 'mjpeg'],
    pose_versions: [1, 2], features: [], models: { lite: true, full: true, heavy: false, hands: true } },
  capabilities: { webcam: true, camera_discovery: true, video_upload: false, pose_landmarker: true,
    hand_landmarker: true, face_landmarker: false, calibration: true, recordings: false,
    exporters: { json: false, csv: false, bvh: false, glb: false, fbx: false } },
};
const idle = { state: 'IDLE', session_id: null, frame_count: 0, metrics: {} };
const snapshot = (id, state = 'RUNNING') => ({
  state, session_id: id, frame_count: 2, started_at: new Date().toISOString(), revision: 0, reset_pending: false,
  configuration: defaultTracking, camera: { index: 0, backend: 'auto', requested_width: 640, requested_height: 480, actual_width: 640, actual_height: 480 },
  active_pose_model: 'lite', calibration: { calibrated: false, timestamp: null, seq: null }, tracking_status: 'tracked', metrics: {}, error: null,
});
const point = (id) => ({ id, valid: true, image: null, world: [0, 1, 2], canonical: [0, 1, 2], stabilized: [0, 1, 2] });
const hand = (body_wrist_id, seq, t_ms) => ({
  seq, t_ms, body_wrist_id, model_handedness: null, handedness_score: .8,
  landmarks: [point(20), point(0)], bones: [], angles_deg: {},
});
const frame = (seq = 1, id = session) => ({
  type: 'pose', schema_version: 2, session_id: id, seq, frame_id: seq, t_ms: 34 * seq, source: 'live',
  coordinate_system: 'RH_Y_UP_HIP_RELATIVE', tracking: 'tracked',
  body: [point(32), point(15)], hands: { left: hand(15, seq, 34 * seq), right: hand(16, seq, 34 * seq) },
  bones: [{ parent: 'hips', child: 'shoulders', direction: [0, 1, 0], length_m: .54 }],
  angles_deg: {}, metrics: {}, calibration: { calibrated: false }, smoothing: { enabled: true, preset: 'balanced', bone_stabilization: false },
});

test('validates health, config, response structure, cancellation and loopback URLs', async (t) => {
  assert(canStartTracking(health, null));
  assert(!canStartTracking({ ...health, engine: { ...health.engine, pose_versions: [1] } }, null));
  assert(!canStartTracking({ ...health, capabilities: { ...health.capabilities, pose_landmarker: false } }, null));
  assert(isTrackingStatus(snapshot(session)));
  assert(!isTrackingStatus({ ...snapshot(session), configuration: { ...defaultTracking, smoothing: 'invented' } }));
  assert.equal(backendEndpoint('http://[::1]:8000', '/api/health').href, 'http://[::1]:8000/api/health');
  assert.throws(() => backendEndpoint('http://localhost@external.example', '/api/health'), /loopback/);
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    signal.throwIfAborted();
    return Response.json({ ...health, capabilities: { ...health.capabilities, webcam: 'yes' } });
  });
  const client = new MotionForgeApiClient('http://localhost:8000');
  await assert.rejects(client.getHealth(), { code: 'INVALID_RESPONSE' });
  await assert.rejects(client.getHealth(AbortSignal.abort()), { code: 'CANCELLED' });
});

test('validates v2 with sparse reordered joints, distinct finger namespaces and nullable values', () => {
  const pose = frame();
  const parse = (value) => parseTrackingMessage(JSON.stringify(value));
  const packet = parse(pose);
  assert.equal(packet.body.find((j) => j.id === 15).world[1], 1);
  assert.equal(packet.hands.left.landmarks.find((j) => j.id === 0).id, 0);
  assert.equal(packet.hands.right.body_wrist_id, 16);
  assert.equal(parse({ ...pose, hands: { left: null, right: null } }).hands.left, null);
  assert.equal(parse({ ...pose, body: [...pose.body, point(15)] }), null);
  assert.equal(parse({ ...pose, body: [{ ...point(15), world: ['bad',0,0] }] }), null);
  assert.equal(parse({ ...pose, hands: { ...pose.hands, right: hand(16, 0, 34) } }), null);
  assert.equal(parse({ ...pose, schema_version: 1 }), null);
  assert.equal(parseTrackingMessage('{bad'), null);
});

class FakeSocket {
  static CLOSING = 2;
  static CLOSED = 3;
  static connections = [];
  readyState = 1;
  constructor(url) { this.url = url; FakeSocket.connections.push(this); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  emit(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
}
function mockSocket(t) {
  const original = globalThis.WebSocket;
  globalThis.WebSocket = FakeSocket;
  t.after(() => { globalThis.WebSocket = original; });
}
test('orders stream frames, handles reconnect cancellation, and ignores the previous session', async (t) => {
  mockSocket(t);
  const service = new PoseWebSocketService();
  const seen = [];
  const states = [];
  service.connect('http://localhost:8000', session, { onMessage: (p) => seen.push(p), onState: (s) => states.push(s), onStale: () => {} });
  const ws = FakeSocket.connections.at(-1);
  assert.equal(ws.url.searchParams.get('version'), '2');
  ws.emit(frame(2));
  ws.emit(frame(1));
  ws.emit(frame(3, other));
  ws.emit({ ...frame(4), t_ms: 68, hands: { left: null, right: null } });
  assert.deepEqual(seen.map((p) => p.seq), [2]);
  ws.close();
  assert.equal(states.at(-1), 'reconnecting');
  service.disconnect();
  await wait(440);
  assert.equal(FakeSocket.connections.at(-1), ws);
});

test('compact stream reconnects once and retains ordering across the reconnect', async (t) => {
  mockSocket(t);
  const service = new PoseWebSocketService();
  const seen = [];
  const states = [];
  service.connect('http://localhost:8000', session, {
    onMessage: (p) => seen.push(p.seq), onState: (s) => states.push(s), onStale: () => {},
  }, false, true);
  t.after(() => service.disconnect());
  const first = FakeSocket.connections.at(-1);
  const connections = FakeSocket.connections.length;
  assert.equal(first.url.searchParams.get('compact'), 'true');
  assert.equal(first.url.searchParams.has('raw'), false);
  first.emit(frame(2));
  first.close();
  await wait(440);
  const next = FakeSocket.connections.at(-1);
  assert.equal(FakeSocket.connections.length, connections + 1);
  next.onopen();
  first.emit(frame(4));
  next.emit(frame(1));
  next.emit(frame(3));
  assert.deepEqual(seen, [2, 3]);
  assert.equal(states.at(-1), 'connected');
});

test('Live session requests are scoped, stale polls stay out, and Preview exits without taking a foreign camera', async (t) => {
  mockSocket(t);
  let finishPoll;
  let remote = idle;
  let conflict = true;
  let stopped = 0;
  let rejectCalibration = false;
  let rejectStop = true;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = url.pathname;
    const data = init.body ? JSON.parse(init.body) : null;
    if (path.endsWith('/start')) {
      if (conflict) return Response.json({ code: 'CAMERA_BUSY', message: 'Camera already owned.' }, { status: 409 });
      remote = snapshot(url.searchParams.get('session_id'));
      return Response.json(remote, { status: 202 });
    }
    if (path.endsWith('/stop')) {
      assert.equal(data.session_id, remote.session_id);
      if (rejectStop) return Response.json({ code: 'STOP_FAILED', message: 'Camera is still running.' }, { status: 503 });
      stopped++;
      return Response.json(remote = idle);
    }
    if (path.endsWith('/config')) {
      assert.equal(url.searchParams.get('session_id'), remote.session_id);
      remote = { ...remote, revision: 1, configuration: { ...remote.configuration, ...data } };
      return Response.json(remote);
    }
    if (path.endsWith('/calibrate')) return rejectCalibration ?
      Response.json({ code: 'CALIBRATION_REJECTED', message: 'Show both hips.' }, { status: 409 }) :
      Response.json({ calibrated: true, timestamp: new Date().toISOString(), visible_joints: 20 });
    if (path.endsWith('/status')) return new Promise((resolve) => { const stale = remote; finishPoll = () => resolve(Response.json(stale)); });
    throw new Error(path);
  });
  const store = useStudioStore;
  await store.getState().startLiveCapture();
  assert.equal(store.getState().liveSessionId, null);
  await store.getState().setMode('live');
  store.setState({ backendStatus: 'connected', liveHealth: health, backendCapabilities: health.capabilities });
  await store.getState().startLiveCapture();
  assert.match(store.getState().liveError, /already owned/);
  assert.equal(stopped, 0);
  conflict = false;
  await Promise.all([store.getState().startLiveCapture(), store.getState().startLiveCapture()]);
  const owned = store.getState().liveSessionId;
  const ws = FakeSocket.connections.at(-1);
  ws.emit(frame(1, owned));
  assert(liveFrames.pose.hands.right);
  const oneHand = frame(2, owned);
  ws.emit({ ...oneHand, hands: { left: oneHand.hands.left, right: null } });
  assert(liveFrames.pose.hands.left);
  assert.equal(liveFrames.pose.hands.right, null);
  ws.emit({ ...frame(3, owned), tracking: 'no_person', body: [], hands: { left: null, right: null } });
  assert.equal(liveFrames.pose, null);
  const oldPoll = store.getState().pollLive(new AbortController().signal);
  await store.getState().patchLive({ smoothing: 'stable' });
  finishPoll();
  await oldPoll;
  assert.equal(store.getState().liveSnapshot.configuration.smoothing, 'stable');
  assert((await store.getState().calibrateLive()).ok);
  rejectCalibration = true;
  assert.deepEqual(await store.getState().calibrateLive(), { ok: false, message: 'Show both hips.' });
  assert.equal(await store.getState().stopLiveCapture(), false);
  assert.equal(store.getState().liveSessionId, owned);
  assert.equal(store.getState().liveCaptureActive, true);
  const resumed = FakeSocket.connections.at(-1);
  assert.notEqual(resumed, ws);
  assert.equal(ws.readyState, FakeSocket.CLOSED);
  resumed.emit(frame(4, owned));
  assert.equal(liveFrames.pose?.seq, 4);
  rejectStop = false;
  await store.getState().setMode('preview');
  assert.equal(stopped, 1);
  assert.equal(store.getState().liveSessionId, null);
  assert.equal(store.getState().mode, 'preview');
});

test('analytics retains a bounded rolling window', () => {
  let samples = [];
  for (let i = 0; i < 100; i++) samples = appendSample(samples, { seq: i });
  assert.equal(samples.length, 60);
  assert.equal(samples[0].seq, 40);
});

test('Avatar Mode changes the workspace view without touching capture ownership', () => {
  const store = useStudioStore;
  const previous = store.getState();
  try {
    store.setState({ mode: 'live', liveCaptureActive: true, liveSessionId: session, liveConnection: 'connected' });
    store.getState().setAvatarMode(true);
    assert.equal(store.getState().activePage, 'avatar-studio');
    assert.equal(store.getState().avatarMode, true);
    store.getState().setAvatarMode(false);
    assert.equal(store.getState().avatarMode, false);
    assert.equal(store.getState().mode, 'live');
    assert.equal(store.getState().liveSessionId, session);
    assert.equal(store.getState().liveConnection, 'connected');
    assert.equal(store.getState().liveCaptureActive, true);
  } finally {
    store.setState(previous, true);
  }
});

test('MJPEG mount uses the selected session and unmount aborts the image request', () => {
  const client = new MotionForgeApiClient('http://127.0.0.1:8000');
  const image = { src: '', removeAttribute: (key) => { assert.equal(key, 'src'); image.src = ''; } };
  const unmount = client.mountCapturePreview(image, session);
  assert.equal(new URL(image.src).pathname, `/api/capture/${session}/preview`);
  unmount();
  assert.equal(image.src, '');
  const unmountNew = client.mountCapturePreview(image, other);
  assert.equal(new URL(image.src).pathname, `/api/capture/${other}/preview`);
  unmountNew();
});
