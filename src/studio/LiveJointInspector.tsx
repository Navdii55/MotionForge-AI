import { HAND_LANDMARK_NAMES, MEDIAPIPE_LANDMARKS } from '@/src/data/skeletonTopology';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { namespaces } from '@/src/types/tracking';
import type { Namespace } from '@/src/types/tracking';
import type { Vec3Tuple } from '@/src/types/motion';

const bodyNames = MEDIAPIPE_LANDMARKS.map(({ name }) => name);
const names = { body: bodyNames, left: HAND_LANDMARK_NAMES, right: HAND_LANDMARK_NAMES };
const label = { body: 'Body', left: 'Left hand', right: 'Right hand' };
const xyz = (v?: Vec3Tuple | null) => v ? v.map((n) => n.toFixed(3)).join(' / ') : 'Unavailable';
const score = (v?: number | null) => v == null ? 'Unavailable' : `${(v * 100).toFixed(1)}%`;
const field = 'w-full rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] p-1.5 text-xs';

export function LiveJointInspector() {
  const pose = useStudioStore((s) => s.liveSample);
  const space = useStudioStore((s) => s.liveNamespace);
  const id = useStudioStore((s) => s.selectedJointId) ?? 0;
  const setId = useStudioStore((s) => s.setSelectedJointId);
  const set = useStudioStore((s) => s.setTrackingControl);
  const raw = useStudioStore((s) => s.liveRaw);
  const setRaw = useStudioStore((s) => s.setLiveRaw);
  const selected = names[space][id] ?? 'Unavailable';
  const hand = space !== 'body' ? pose?.hands[space] : null;
  const joint = (space === 'body' ? pose?.body : hand?.landmarks)?.find((j) => j.id === id);
  const original = (space === 'body' ? pose?.raw?.body : pose?.raw?.hands[space])?.find((j) => j.id === id);
  const bone = (space === 'body' ? pose?.bones : hand?.bones)?.find((item) => item.child === id);
  const angle = (space === 'body' ? pose?.angles_deg : hand?.angles_deg)?.[selected];
  const rows = [
    ['Validity', joint ? joint.valid ? 'Valid' : 'Invalid' : 'Unavailable'],
    ['Canonical X/Y/Z (m)', xyz(joint?.canonical)], ['Stabilized X/Y/Z (m)', xyz(joint?.stabilized)],
    ['Visibility', score(joint?.visibility)], ['Presence', score(joint?.presence)],
    ...(space === 'body' ? [] : [['Hand classification', score(hand?.handedness_score)]]),
    ['Estimated angle', angle == null ? 'Unavailable' : `${angle.toFixed(1)}°`],
    ['Parent bone length', bone?.length_m == null ? 'Unavailable' : `${bone.length_m.toFixed(3)} m`],
    ['Parent bone direction', xyz(bone?.direction)],
    ...(raw ? [['Raw model world X/Y/Z', xyz(original?.world)], ['Raw model image X/Y/Z', xyz(original?.image)]] : []),
  ];
  return <div className="space-y-2 text-xs">
    <label className="block">Namespace
      <select className={field} value={space} onChange={(e) => { set('liveNamespace', e.target.value as Namespace); setId(0); }}>
        {namespaces.map((key) => <option key={key} value={key}>{label[key]}</option>)}
      </select>
    </label>
    <label className="block">Landmark ID
      <select className={field} value={id} onChange={(e) => setId(Number(e.target.value))}>
        {names[space].map((name, index) => <option key={name} value={index}>{index} · {name.replaceAll('_', ' ')}</option>)}
      </select>
    </label>
    <label className="flex gap-2"><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} />Request raw model coordinates</label>
    <dl className="grid grid-cols-1 gap-1 rounded border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-2">
      {rows.map(([key, value]) => <div className="flex flex-wrap justify-between gap-1" key={key}>
        <dt className="text-[var(--mf-text-muted)]">{key}</dt><dd className="font-mono-tabular">{value}</dd>
      </div>)}
    </dl>
  </div>;
}
