import type { ExportHistoryItem, MotionFrame, RecordingSession } from '@/src/types/motion';
import { interpolateMotionFrames } from '@/src/utils/kinematics';
import { indexLandmarks, validWorld } from '@/src/utils/landmarks';

export interface ExportOptionsConfig {
  fileName: string;
  frameStart: number;
  frameEnd: number;
  fps: number;
  includeRawLandmarks: boolean;
  includeConfidence: boolean;
}

/**
 * Resample a chronological slice of MotionFrames onto a target frame rate
 * using quaternion SLERP for joint orientations and linear interpolation for
 * world/image landmarks and root position.
 */
export function resampleMotionFrames(frames: MotionFrame[], targetFps: number): MotionFrame[] {
  if (frames.length === 0) return [];
  if (frames.length === 1) {
    return [{ ...frames[0], seq: 0, t_ms: 0 }];
  }

  const safeFps = Math.max(1, Math.min(120, Math.round(targetFps)));
  const t0 = frames[0].t_ms;
  const tEnd = frames[frames.length - 1].t_ms;
  const durationMs = Math.max(0, tEnd - t0);

  if (durationMs === 0) {
    return frames.map((f, idx) => ({
      ...f,
      seq: idx,
      t_ms: Math.round((idx * 1000) / safeFps),
    }));
  }

  const stepMs = 1000 / safeFps;
  const sampleCount = Math.max(2, Math.floor(durationMs / stepMs) + 1);
  const resampled: MotionFrame[] = [];

  let srcIdx = 0;
  for (let k = 0; k < sampleCount; k++) {
    const sampleOffsetMs = Math.min(durationMs, k * stepMs);
    const targetT = t0 + sampleOffsetMs;

    while (srcIdx < frames.length - 2 && frames[srcIdx + 1].t_ms < targetT) {
      srcIdx++;
    }

    const fA = frames[srcIdx];
    const fB = frames[Math.min(frames.length - 1, srcIdx + 1)];
    const segSpan = fB.t_ms - fA.t_ms;
    const alpha = segSpan > 0 ? (targetT - fA.t_ms) / segSpan : 0;

    resampled.push(interpolateMotionFrames(fA, fB, alpha, k, Math.round(sampleOffsetMs)));
  }

  return resampled;
}

export function getExportedFrames(
  recording: RecordingSession,
  options: Pick<ExportOptionsConfig, 'frameStart' | 'frameEnd' | 'fps'>
): MotionFrame[] {
  const start = Math.max(0, options.frameStart);
  const end = Math.min(recording.frames.length - 1, options.frameEnd);
  if (end < start) return [];
  const sliced = recording.frames.slice(start, end + 1);
  return resampleMotionFrames(sliced, options.fps);
}

export function buildJsonExportContent(recording: RecordingSession, options: ExportOptionsConfig): string {
  const resampled = getExportedFrames(recording, options);
  const safeFps = Math.max(1, Math.min(120, Math.round(options.fps)));
  const payload = {
    schema_version: 1,
    generator: 'MotionForge AI Studio',
    source: recording.source,
    demonstration_data: recording.source === 'preview',
    coordinate_system: 'RH_Y_UP_HIP_RELATIVE',
    recording: {
      id: recording.id,
      name: recording.name,
      fps: safeFps,
      source_fps: recording.fps,
      frame_count: resampled.length,
      duration_ms: resampled.length > 0 ? resampled[resampled.length - 1].t_ms - resampled[0].t_ms : 0,
      created_at: recording.created_at,
    },
    frames: resampled.map((f) => ({
      seq: f.seq,
      t_ms: f.t_ms,
      tracking: f.tracking,
      root_position: f.root_position,
      rotations: f.rotations,
      joint_angles_deg: f.joint_angles_deg,
      landmarks: f.landmarks.map((lm) => ({
        id: lm.id,
        name: lm.name,
        world: lm.world,
        image: lm.image,
        valid: lm.valid,
        ...(options.includeConfidence ? { confidence: lm.confidence } : {}),
      })),
      ...(options.includeRawLandmarks && f.raw_landmarks ? { raw_landmarks: f.raw_landmarks } : {}),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildCsvExportContent(recording: RecordingSession, options: ExportOptionsConfig): string {
  const resampled = getExportedFrames(recording, options);
  const headers = [
    'seq',
    't_ms',
    'source',
    'tracking',
    'root_x',
    'root_y',
    'root_z',
    'left_elbow_deg',
    'right_elbow_deg',
    'left_knee_deg',
    'right_knee_deg',
    'left_shoulder_deg',
    'right_shoulder_deg',
    'spine_flex_deg',
  ];

  if (options.includeConfidence) {
    headers.push('confidence_avg');
  }

  for (let id = 0; id < 33; id++) {
    headers.push(`lm${id}_wx`, `lm${id}_wy`, `lm${id}_wz`);
  }

  const rows: string[] = [headers.join(',')];

  for (const frame of resampled) {
    const row: Array<string | number> = [
      frame.seq,
      frame.t_ms,
      frame.source,
      frame.tracking,
      frame.root_position[0].toFixed(5),
      frame.root_position[1].toFixed(5),
      frame.root_position[2].toFixed(5),
      frame.joint_angles_deg.left_elbow ?? '',
      frame.joint_angles_deg.right_elbow ?? '',
      frame.joint_angles_deg.left_knee ?? '',
      frame.joint_angles_deg.right_knee ?? '',
      frame.joint_angles_deg.left_shoulder ?? '',
      frame.joint_angles_deg.right_shoulder ?? '',
      frame.joint_angles_deg.spine_flex ?? '',
    ];
    if (options.includeConfidence) {
      row.push(frame.metrics.confidence_avg);
    }
    const byId = indexLandmarks(frame.landmarks);
    for (let id = 0; id < 33; id++) {
      const w = validWorld(byId.get(id));
      if (w) {
        row.push(w[0].toFixed(5), w[1].toFixed(5), w[2].toFixed(5));
      } else {
        row.push('', '', '');
      }
    }
    rows.push(row.join(','));
  }

  return rows.join('\n');
}

export function triggerFileDownload(content: string, fileName: string, mimeType: string): number {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return blob.size;
}

export function createExportHistoryEntry(
  recording: RecordingSession,
  format: ExportHistoryItem['format'],
  fileName: string,
  frameCount: number,
  fps: number,
  sizeBytes: number
): ExportHistoryItem {
  return {
    id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recording_id: recording.id,
    recording_name: recording.name,
    format,
    file_name: fileName,
    frame_count: frameCount,
    fps,
    source: recording.source,
    created_at: new Date().toISOString(),
    status: 'completed',
    size_bytes: sizeBytes,
  };
}
