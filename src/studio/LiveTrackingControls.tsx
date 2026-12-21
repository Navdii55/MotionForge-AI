import { useId, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import { Switch } from '@/src/components/ui/switch';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { cameraBackends, models, presets, smoothingPresets } from '@/src/types/tracking';

const field = 'h-7 min-w-0 max-w-36 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-1.5 text-xs';
const row = 'flex items-center justify-between gap-2';
const dimensions = ['preset', '640x480', '960x540', '1280x720', '1920x1080'];
const qualities = { performance: 'Performance', balanced: 'Balanced', quality: 'Quality' };

function Toggle({ label, checked, disabled, change }: { label: string; checked: boolean; disabled?: boolean; change: (value: boolean) => void }) {
  const id = useId();
  return <label htmlFor={id} className={row}>{label}<Switch id={id} checked={checked} disabled={disabled} onCheckedChange={change} /></label>;
}

export function LiveTrackingControls({ defaultsOnly = false }: { defaultsOnly?: boolean }) {
  const cfg = useStudioStore((s) => s.liveConfig);
  const snapshot = useStudioStore((s) => s.liveSnapshot);
  const session = useStudioStore((s) => s.liveSessionId);
  const busy = useStudioStore((s) => s.liveBusy);
  const error = useStudioStore((s) => s.liveError);
  const health = useStudioStore((s) => s.liveHealth);
  const devices = useStudioStore((s) => s.availableDevices);
  const set = useStudioStore((s) => s.setLiveDefaults);
  const patch = useStudioStore((s) => s.patchLive);
  const reset = useStudioStore((s) => s.resetLive);
  const calibrate = useStudioStore((s) => s.calibrateLive);
  const [notice, setNotice] = useState<{ session: string | null; text: string } | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const active = session && snapshot?.session_id === session ? snapshot : null;
  const activeConfig = active?.configuration;
  const runtime = defaultsOnly ? cfg : activeConfig ?? cfg;
  const ready = active?.state === 'RUNNING';
  const requested = cfg.width !== null && cfg.height !== null ? `${cfg.width}x${cfg.height}` : 'preset';
  const present = health?.engine?.models;
  const [width, height] = [active?.camera?.actual_width, active?.camera?.actual_height];

  async function restart() {
    setConfirmRestart(false);
    const studio = useStudioStore.getState();
    if (await studio.stopLiveCapture()) await studio.startLiveCapture();
  }

  return (
    <div className="flex flex-col gap-2.5 text-xs">
      <fieldset disabled={!!busy} className="flex flex-col gap-2">
        <legend className="mb-1 text-[var(--mf-text-muted)]">{active && !defaultsOnly ? 'Next capture settings' : 'Live capture defaults'}</legend>
        <label className={row}>Camera
          <select className={field} value={cfg.camera_index} onChange={(e) => set({ camera_index: Number(e.target.value) })}>
            {!devices.some((d) => Number(d.id) === cfg.camera_index) && <option value={cfg.camera_index}>Index {cfg.camera_index}</option>}
            {devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <label className={row}>Tracking preset
          <select className={field} value={cfg.preset} onChange={(e) => set({ preset: e.target.value as typeof cfg.preset, width: null, height: null, pose_model: null })}>
            {presets.map((key) => <option key={key} value={key}>{qualities[key]}</option>)}
          </select>
        </label>
        <label className={row}>Camera backend
          <select className={field} value={cfg.camera_backend} onChange={(e) => set({ camera_backend: e.target.value as typeof cfg.camera_backend })}>
            {cameraBackends.map((key) => <option key={key}>{key}</option>)}
          </select>
        </label>
        <label className={row}>Requested resolution
          <select className={field} value={requested} onChange={(e) => {
            const [w, h] = e.target.value.split('x').map(Number);
            set({ width: w || null, height: h || null });
          }}>
            {!dimensions.includes(requested) && <option value={requested}>{requested}</option>}
            {dimensions.map((key) => <option key={key} value={key}>{key === 'preset' ? 'Preset default' : key}</option>)}
          </select>
        </label>
        <label className={row}>Pose model
          <select className={field} value={cfg.pose_model ?? 'preset'} onChange={(e) => set({ pose_model: e.target.value === 'preset' ? null : e.target.value as typeof cfg.pose_model })}>
            <option value="preset">Preset default</option>
            {models.map((key) => <option key={key} value={key} disabled={present?.[key] === false}>{key}{present?.[key] === false ? ' (missing)' : ''}</option>)}
          </select>
        </label>
        <Toggle label="Track hands" checked={cfg.hands} disabled={!!busy || present?.hands === false} change={(hands) => set({ hands })} />
        <label className={row}>Hand frame interval
          <input className={field + ' w-16'} type="number" min={1} max={30} placeholder="Auto" value={cfg.hand_every ?? ''}
            onChange={(e) => set({ hand_every: e.target.value === '' ? null : Math.max(1, Math.min(30, e.target.valueAsNumber)) })} />
        </label>
        <Toggle label="Adaptive inference" checked={cfg.adaptive} disabled={!!busy} change={(adaptive) => set({ adaptive })} />
        {cfg.adaptive && <label className={row}>Adaptive target FPS
          <input className={field + ' w-16'} type="number" min={1} max={60} value={cfg.adaptive_target_fps}
            onChange={(e) => {
              if (e.target.value !== '') set({ adaptive_target_fps: Math.max(1, Math.min(60, e.target.valueAsNumber)) });
            }} />
        </label>}
        <details>
          <summary className="cursor-pointer text-[var(--mf-text-muted)]">Confidence thresholds</summary>
          {([['detection_confidence', 'Detection'], ['presence_confidence', 'Presence'], ['tracking_confidence', 'Tracking'], ['landmark_confidence', 'Landmark']] as const).map(([key, label]) => (
            <label className={row + ' mt-1'} key={key}>{label}
              <input className={field + ' w-16'} type="number" min={0} max={1} step={.05} value={cfg[key]} onChange={(e) => {
                if (e.target.value !== '') set({ [key]: Math.max(0, Math.min(1, e.target.valueAsNumber)) });
              }} />
            </label>
          ))}
        </details>
        {activeConfig && !defaultsOnly && (
          <>
            <div className="text-[var(--mf-text-muted)]">
              Active {qualities[activeConfig.preset]} · {active.active_pose_model} · {width && height ? `${width}×${height}` : 'Negotiating'}
              {' · '}{activeConfig.camera_backend} · {activeConfig.hands
                ? `Hands on · interval ${active.metrics.hand_every ?? activeConfig.hand_every ?? 'from preset'}`
                : 'Hands off'}
            </div>
            <details className="text-[var(--mf-text-muted)]">
              <summary className="cursor-pointer">Active camera and confidence settings</summary>
              <p>Camera {activeConfig.camera_index} · Requested {active.camera?.requested_width}×{active.camera?.requested_height}</p>
              <p>Adaptive inference {activeConfig.adaptive ? `target ${activeConfig.adaptive_target_fps} FPS` : 'off'}</p>
              <p>Detection {activeConfig.detection_confidence} · Presence {activeConfig.presence_confidence}</p>
              <p>Tracking {activeConfig.tracking_confidence} · Landmark {activeConfig.landmark_confidence}</p>
            </details>
            {confirmRestart ? <div className="flex flex-wrap gap-2">
              <span className="w-full">Interrupt this capture and restart with these settings?</span>
              <Button size="sm" onClick={() => void restart()}>Confirm restart</Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirmRestart(false)}>Cancel</Button>
            </div> : <Button variant="secondary" size="sm" disabled={!ready} onClick={() => setConfirmRestart(true)}>Restart with settings</Button>}
          </>
        )}
      </fieldset>
      <fieldset disabled={!!busy} className="flex flex-col gap-2 border-t border-[var(--mf-border)] pt-2">
        <legend className="text-[var(--mf-text-muted)]">{defaultsOnly ? 'Stabilization defaults' : 'Runtime settings'}</legend>
        <label className={row}>Smoothing
          <select className={field} value={runtime.smoothing} onChange={(e) => {
            const smoothing = e.target.value as typeof cfg.smoothing;
            if (defaultsOnly) set({ smoothing }); else void patch({ smoothing });
          }}>
            {smoothingPresets.map((key) => <option key={key} value={key}>{key}</option>)}
          </select>
        </label>
        <Toggle label="Bone stabilization" checked={runtime.bone_stabilization} disabled={!!busy}
          change={(bone_stabilization) => defaultsOnly ? set({ bone_stabilization }) : void patch({ bone_stabilization })} />
        <Toggle label="Automatic calibration" checked={runtime.auto_calibrate} disabled={!!busy}
          change={(auto_calibrate) => defaultsOnly ? set({ auto_calibrate }) : void patch({ auto_calibrate })} />
        {!defaultsOnly && (
          <details>
            <summary className="cursor-pointer text-[var(--mf-text-muted)]">Camera preview settings</summary>
            <div className="mt-1 flex flex-col gap-2">
              {([['body_overlay', 'Body overlay'], ['hand_overlay', 'Finger overlay'], ['mirror', 'Mirror preview']] as const).map(([key, label]) =>
                <Toggle key={key} label={label} checked={runtime.preview[key]} disabled={!!busy} change={(value) => void patch({ preview: { [key]: value } })} />)}
              <label className={row}>Preview size
                <select className={field} value={`${runtime.preview.max_width}x${runtime.preview.max_height}`} onChange={(e) => {
                  const [max_width, max_height] = e.target.value.split('x').map(Number);
                  void patch({ preview: { max_width, max_height } });
                }}>{['320x240', '640x480', '960x540', '1280x720'].map((size) => <option key={size}>{size}</option>)}</select>
              </label>
              {([['fps', 'Preview FPS', 1, 30], ['jpeg_quality', 'JPEG quality', 30, 95]] as const).map(([key, label, min, max]) =>
                <label className={row} key={key}>{label}
                  <input key={runtime.preview[key]} aria-label={label} className={field + ' w-16'} type="number" min={min} max={max}
                    defaultValue={runtime.preview[key]} onBlur={(e) => {
                      const value = e.target.valueAsNumber;
                      if (Number.isInteger(value) && value >= min && value <= max && value !== runtime.preview[key]) {
                        e.target.value = String(runtime.preview[key]);
                        void patch({ preview: { [key]: value } });
                      } else e.target.value = String(runtime.preview[key]);
                    }} />
                </label>)}
            </div>
          </details>
        )}
      </fieldset>
      {!defaultsOnly && <>
        <div className="border-t border-[var(--mf-border)] pt-2">
          <div className="font-medium">Neutral-pose calibration</div>
          <p className="my-1 text-[var(--mf-text-muted)]">Stand fully in view with legs straight and arms at your sides. Keep shoulders, elbows, wrists, hips, knees and ankles visible.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!ready || !!busy || !health?.capabilities.calibration} onClick={async () => {
              setNotice(null);
              const result = await calibrate();
              setNotice({ session, text: result.message });
            }}>Calibrate</Button>
            <Button variant="secondary" size="sm" disabled={!ready || !!busy} onClick={() => { setNotice(null); void reset(); }}>Reset calibration</Button>
          </div>
          {active?.calibration?.calibrated && <p className="mt-1 text-[var(--mf-text-muted)]">Calibrated at frame {active.calibration.seq}.</p>}
          {active?.calibration?.measurements && <dl className="mt-1 text-[var(--mf-text-muted)]">
            <dt>Estimated measurements</dt>
            <dd>Shoulders {active.calibration.measurements.shoulder_width_m.toFixed(2)} m · Hips {active.calibration.measurements.hip_width_m.toFixed(2)} m</dd>
            <dd>Torso {active.calibration.measurements.torso_length_m.toFixed(2)} m</dd>
            <dd>Arms {active.calibration.measurements.arm_lengths_m.map((n) => n.toFixed(2)).join(' / ')} m</dd>
            <dd>Legs {active.calibration.measurements.leg_lengths_m.map((n) => n.toFixed(2)).join(' / ')} m</dd>
          </dl>}
        </div>
        <p role="status" className={error ? 'text-[#D93829]' : 'text-[var(--mf-text-muted)]'}>
          {busy ?? error ?? (active?.reset_pending ? 'Reset pending' : null) ??
            (notice?.session === session ? notice?.text : null) ?? (activeConfig && `Applied · ${activeConfig.smoothing} smoothing`)}
        </p>
      </>}
    </div>
  );
}
