import { Activity } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useStudioStore } from '@/src/stores/useStudioStore';

const fields = [
  ['capture_fps', 'Camera FPS'], ['processed_fps', 'Inference / processed FPS'], ['receive_fps', 'WebSocket receive FPS'], ['render_fps', 'Three.js render FPS'],
  ['body_input_edge_px', 'Body input long edge (px)'],
  ['body_inference_ms', 'Body inference (ms)'], ['hand_inference_ms', 'Hand inference (ms)'],
  ['reconstruction_ms', 'Reconstruction (ms)'], ['smoothing_ms', 'Smoothing (ms)'],
  ['serialization_ms', 'JSON (ms)'], ['jpeg_ms', 'JPEG (ms)'], ['capture_to_skeleton_ms', 'Capture delivery to skeleton (ms)'],
  ['preview_age_ms', 'Capture delivery to JPEG ready (ms)'], ['pose_delivery_age_ms', 'Capture delivery to WebSocket send (ms)'],
  ['capture_queue_depth', 'Queued camera frames'], ['stream_queue_depth', 'Queued frames per stream (max)'],
  ['expired_camera_frames', 'Expired waiting camera frames'], ['stream_replacements', 'Stream frame replacements'],
  ['tracking_confidence_avg', 'Mean body landmark score (%)'],
  ['browser_update_ms', 'Body buffer update (ms)'], ['dropped_frames', 'Dropped camera frames'],
  ['body_count', 'Body landmarks'], ['left_count', 'Left hand landmarks'], ['right_count', 'Right hand landmarks'],
  ['canonical_body_count', 'Valid canonical body joints'],
  ['canonical_count', 'Valid canonical landmarks'], ['stabilized_count', 'Valid stabilized landmarks'],
  ['two_hands_detected_frames', 'Frames with both hands'],
  ['session_seconds', 'Session duration (s)'], ['cpu_percent', 'Backend CPU (% of one core)'],
] as const;
const lines = [
  ['capture_fps', 'Camera', '#58dce5'], ['processed_fps', 'Processed', '#ff642e'],
  ['receive_fps', 'Received', '#b9f568'], ['render_fps', 'Rendered', '#a994f3'],
] as const;

export function LiveAnalytics() {
  const session = useStudioStore((s) => s.liveSessionId);
  const metrics = useStudioStore((s) => s.liveMetrics);
  const history = useStudioStore((s) => s.liveHistory);
  const status = useStudioStore((s) => s.liveTrackingState);
  const connection = useStudioStore((s) => s.liveConnection);
  const preset = useStudioStore((s) => s.liveSnapshot?.configuration?.preset);
  const card = 'rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] p-3';
  return <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
    <header className={card + ' flex flex-wrap items-center gap-2 text-xs'}>
      <Activity className="h-4 w-4 text-[#FF642E]" />
      <h2 className="font-display font-semibold">Live Motion Analytics</h2>
      <span className="text-[var(--mf-text-muted)]">{session ? `${preset ?? 'Starting'} · ${status.replace('_', ' ')} · stream ${connection}` : 'Start a session to measure Live tracking.'}</span>
    </header>
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
      {fields.map(([key, label]) => <div key={key} className={card}>
        <dt className="text-[11px] text-[var(--mf-text-muted)]">{label}</dt>
        <dd className="mt-1 font-mono-tabular text-sm">{metrics?.[key] == null ? '—' :
          Number((metrics[key] * (key === 'tracking_confidence_avg' ? 100 : 1)).toFixed(2))}</dd>
      </div>)}
    </dl>
    {history.length > 1 && <section className={card}>
      <div className="mb-2 flex flex-wrap gap-3 text-xs">
        {lines.map(([key, label, color]) => <span key={key} style={{ color }}>{label}</span>)}
      </div>
      <div className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={history}>
            <CartesianGrid stroke="var(--mf-border)" strokeDasharray="3 3" />
            <XAxis dataKey="session_seconds" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(time) => `${Math.round(time)}s`} />
            <YAxis width={42} />
            <Tooltip labelFormatter={(time) => `${Number(time).toFixed(1)} s`} />
            {lines.map(([key, label, color]) => <Line key={key} dataKey={key} name={label} stroke={color} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>}
  </div>;
}
