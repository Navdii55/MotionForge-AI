import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Activity } from 'lucide-react';
import { MEDIAPIPE_LANDMARKS } from '@/src/data/skeletonTopology';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { validWorld } from '@/src/utils/landmarks';
import { LiveAnalytics } from '@/src/studio/LiveAnalytics';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';

export const MotionAnalyticsPage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  return mode === 'live' ? <LiveAnalytics /> : <RecordedAnalytics />;
};

const RecordedAnalytics: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const liveRecordings = useLibraryStore((s) => s.liveRecordings);
  const loadedLiveMotions = useLibraryStore((s) => s.loadedLiveMotions);
  const fetchLiveRecordingMotion = useLibraryStore((s) => s.fetchLiveRecordingMotion);

  const [selectedId, setSelectedId] = useState<string>('');
  const [inspectedJointId, setInspectedJointId] = useState<number>(15); // left_wrist
  const [sessionFilter, setSessionFilter] = useState<'all' | 'recent'>('all');

  const availableRecs = useMemo(() => {
    if (mode === 'live') {
      const sorted = [...liveRecordings].map((r) => ({ id: r.id, name: r.name, created_at: r.created_at }));
      return sessionFilter === 'recent' ? sorted.slice(0, 2) : sorted;
    }
    const sorted = [...previewRecordings];
    return sessionFilter === 'recent' ? sorted.slice(0, 2) : sorted;
  }, [mode, liveRecordings, previewRecordings, sessionFilter]);

  const effectiveId = selectedId && availableRecs.some((r) => r.id === selectedId)
    ? selectedId
    : availableRecs[0]?.id ?? '';

  useEffect(() => {
    if (mode === 'live' && backendStatus === 'connected' && effectiveId && !loadedLiveMotions[effectiveId]) {
      const meta = liveRecordings.find((r) => r.id === effectiveId);
      if (meta) {
        void fetchLiveRecordingMotion(meta);
      }
    }
  }, [mode, backendStatus, effectiveId, loadedLiveMotions, liveRecordings, fetchLiveRecordingMotion]);

  const activeSession = useMemo(() => {
    if (!effectiveId) return null;
    if (mode === 'preview') {
      return previewRecordings.find((r) => r.id === effectiveId) ?? null;
    }
    return loadedLiveMotions[effectiveId] ?? null;
  }, [effectiveId, mode, previewRecordings, loadedLiveMotions]);

  const handleSelectRecording = async (id: string) => {
    setSelectedId(id);
    if (mode === 'live') {
      const meta = liveRecordings.find((r) => r.id === id);
      if (meta) await fetchLiveRecordingMotion(meta);
    }
  };

  const chartSeries = useMemo(() => {
    if (!activeSession || activeSession.frames.length === 0) return [];
    const frames = activeSession.frames;
    return frames.map((f, idx) => {
      const prev = idx > 0 ? frames[idx - 1] : f;
      const dtSec = Math.max(0.001, (f.t_ms - prev.t_ms) / 1000);
      const currW = validWorld(f.landmarks.find((joint) => joint.id === inspectedJointId));
      const prevW = validWorld(prev.landmarks.find((joint) => joint.id === inspectedJointId));
      const velocity = currW && prevW
        ? Number((Math.hypot(currW[0] - prevW[0], currW[1] - prevW[1], currW[2] - prevW[2]) / dtSec).toFixed(3))
        : null;

      const { left_knee, right_knee, left_elbow, right_elbow } = f.joint_angles_deg;
      const symmetry = left_knee != null && right_knee != null && left_elbow != null && right_elbow != null
        ? Math.max(0, Math.round(100 - (Math.abs(left_knee - right_knee) + Math.abs(left_elbow - right_elbow)) * 0.28))
        : null;

      return {
        t: Number((f.t_ms / 1000).toFixed(2)),
        leftElbow: f.joint_angles_deg.left_elbow,
        rightElbow: f.joint_angles_deg.right_elbow,
        leftKnee: f.joint_angles_deg.left_knee,
        rightKnee: f.joint_angles_deg.right_knee,
        velocity,
        confidence: Number((f.metrics.confidence_avg * 100).toFixed(1)),
        symmetry,
        hipX: Number(f.root_position[0].toFixed(3)),
        hipZ: Number(f.root_position[2].toFixed(3)),
      };
    });
  }, [activeSession, inspectedJointId]);

  const summary = useMemo(() => {
    if (chartSeries.length === 0 || !activeSession) return null;
    const avgConf =
      chartSeries.reduce((a, b) => a + b.confidence, 0) / chartSeries.length;
    const velocities = chartSeries.flatMap(({ velocity }) => velocity === null ? [] : [velocity]);
    const symmetries = chartSeries.flatMap(({ symmetry }) => symmetry === null ? [] : [symmetry]);
    const avgInf =
      activeSession.frames.reduce((a, b) => a + b.metrics.inference_ms, 0) /
      activeSession.frames.length;

    return {
      avgConf: avgConf.toFixed(1),
      peakVel: velocities.length ? `${Math.max(...velocities).toFixed(2)} m/s` : '—',
      avgSym: symmetries.length ? `${(symmetries.reduce((a, b) => a + b, 0) / symmetries.length).toFixed(0)}%` : '—',
      avgInf: avgInf.toFixed(1),
    };
  }, [chartSeries, activeSession]);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {/* Header & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-[#FF642E]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
            Motion Analytics
          </span>
          <span className="text-[11px] text-[var(--mf-text-muted)]">
            · {mode === 'preview' ? 'Demonstration Fixture Metrics' : 'Measured Live Session Metrics'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={sessionFilter} onValueChange={(v) => setSessionFilter(v as typeof sessionFilter)}>
            <SelectTrigger className="h-7 w-28 text-[11px]" aria-label="Session filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Sessions</SelectItem>
              <SelectItem value="recent">Recent (2)</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={effectiveId}
            onValueChange={(v) => void handleSelectRecording(v)}
            disabled={availableRecs.length === 0}
          >
            <SelectTrigger className="h-7 w-52 text-[11px]" aria-label="Select recording">
              <SelectValue placeholder="No recordings available" />
            </SelectTrigger>
            <SelectContent>
              {availableRecs.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={String(inspectedJointId)} onValueChange={(v) => setInspectedJointId(Number(v))}>
            <SelectTrigger className="h-7 w-40 text-[11px]" aria-label="Inspect joint">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MEDIAPIPE_LANDMARKS.filter((l) => l.id >= 11).map((l) => (
                <SelectItem key={l.id} value={String(l.id)}>
                  #{l.id} {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {!activeSession || !summary ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-8 text-center">
          <Activity className="h-8 w-8 text-[var(--mf-text-subtle)] mb-2" />
          <p className="font-display text-sm font-semibold text-[var(--mf-text)]">
            No Motion Data Available
          </p>
          <p className="mt-1 max-w-sm text-xs text-[var(--mf-text-muted)]">
            {mode === 'live'
              ? 'Select a completed Live AI recording from your Python backend to inspect measured joint angles, velocities, and inference metrics.'
              : 'No preview recordings found in local storage. Record or restore demonstration fixtures to inspect analytics.'}
          </p>
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3">
              <div className="text-[11px] text-[var(--mf-text-muted)]">Avg Confidence</div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-[#4D8B16] dark:text-[#B9F568]">
                {summary.avgConf}%
              </div>
            </div>
            <div className="rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3">
              <div className="text-[11px] text-[var(--mf-text-muted)]">Peak Joint Velocity</div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-[var(--mf-text)]">
                {summary.peakVel}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3">
              <div className="text-[11px] text-[var(--mf-text-muted)]">Motion Symmetry</div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-[var(--mf-text)]">
                {summary.avgSym}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3">
              <div className="text-[11px] text-[var(--mf-text-muted)]">
                {mode === 'preview' ? 'Fixture FPS' : 'Mean Inference'}
              </div>
              <div className="mt-1 font-mono-tabular text-lg font-semibold text-[#FF642E]">
                {mode === 'preview' ? `${activeSession.fps} FPS (Demo)` : `${summary.avgInf} ms`}
              </div>
            </div>
          </div>

          {/* 4 Charts Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Joint Angles */}
            <div className="flex flex-col rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-xs font-semibold text-[var(--mf-text)]">
                  Joint Angles (deg)
                </h3>
                <span className="text-[11px] text-[var(--mf-text-muted)]">Elbows & Knees</span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mf-border)" />
                    <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} unit="s" />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} domain={[0, 185]} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: 'var(--mf-surface-elevated)',
                        borderColor: 'var(--mf-border-strong)',
                        fontSize: 11,
                      }}
                    />
                    <Line type="monotone" dataKey="leftElbow" name="L Elbow" stroke="#FF642E" dot={false} strokeWidth={1.8} />
                    <Line type="monotone" dataKey="rightElbow" name="R Elbow" stroke="#B9F568" dot={false} strokeWidth={1.8} />
                    <Line type="monotone" dataKey="leftKnee" name="L Knee" stroke="#9E9D98" dot={false} strokeWidth={1.5} />
                    <Line type="monotone" dataKey="rightKnee" name="R Knee" stroke="#D4A853" dot={false} strokeWidth={1.5} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Joint Velocity */}
            <div className="flex flex-col rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-xs font-semibold text-[var(--mf-text)]">
                  Selected Joint Velocity (m/s)
                </h3>
                <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                  #{inspectedJointId} {MEDIAPIPE_LANDMARKS[inspectedJointId]?.name}
                </span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mf-border)" />
                    <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} unit="s" />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: 'var(--mf-surface-elevated)',
                        borderColor: 'var(--mf-border-strong)',
                        fontSize: 11,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="velocity"
                      name="Speed (m/s)"
                      stroke="#FF642E"
                      fill="#FF642E"
                      fillOpacity={0.18}
                      strokeWidth={1.8}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Tracking Confidence */}
            <div className="flex flex-col rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-xs font-semibold text-[var(--mf-text)]">
                  Tracking Confidence (%)
                </h3>
                <span className="text-[11px] text-[var(--mf-text-muted)]">
                  {activeSession.frame_count} frames
                </span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mf-border)" />
                    <XAxis dataKey="t" tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} unit="s" />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} domain={[50, 100]} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: 'var(--mf-surface-elevated)',
                        borderColor: 'var(--mf-border-strong)',
                        fontSize: 11,
                      }}
                    />
                    <Line type="monotone" dataKey="confidence" name="Confidence %" stroke="#B9F568" dot={false} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Root Trajectory */}
            <div className="flex flex-col rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-xs font-semibold text-[var(--mf-text)]">
                  Hip Root Trajectory (X/Z m)
                </h3>
                <span className="text-[11px] text-[var(--mf-text-muted)]">Top-down displacement</span>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--mf-border)" />
                    <XAxis type="number" dataKey="hipX" name="X (m)" tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} domain={[-0.25, 0.25]} />
                    <YAxis type="number" dataKey="hipZ" name="Z (m)" tick={{ fontSize: 10, fill: 'var(--mf-text-muted)' }} domain={[-0.25, 0.25]} />
                    <ZAxis range={[25, 25]} />
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: 'var(--mf-surface-elevated)',
                        borderColor: 'var(--mf-border-strong)',
                        fontSize: 11,
                      }}
                    />
                    <Scatter name="Root Position" data={chartSeries} fill="#FF642E" />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
