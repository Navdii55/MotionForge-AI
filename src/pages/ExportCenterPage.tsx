import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download } from 'lucide-react';
import type { ExportHistoryItem, RecordingSession } from '@/src/types/motion';
import { apiClient } from '@/src/services/apiClient';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import {
  buildCsvExportContent,
  buildJsonExportContent,
  createExportHistoryEntry,
  getExportedFrames,
  triggerFileDownload,
} from '@/src/utils/exporters';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Switch } from '@/src/components/ui/switch';

type ExportFormat = ExportHistoryItem['format'];

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  ext: string;
  clientSupported: boolean;
  note: string;
}> = [
  { id: 'json', label: 'JSON Motion Packet', ext: '.json', clientSupported: true, note: 'Full timestamps, landmarks & quaternions' },
  { id: 'csv', label: 'CSV Joint Table', ext: '.csv', clientSupported: true, note: 'Frame-by-frame world coordinates & angles' },
  { id: 'bvh', label: 'Biovision Hierarchy (BVH)', ext: '.bvh', clientSupported: false, note: 'Requires Python backend BVH exporter' },
  { id: 'glb', label: 'glTF Binary (GLB)', ext: '.glb', clientSupported: false, note: 'Requires Python backend rig exporter' },
  { id: 'fbx', label: 'Autodesk FBX', ext: '.fbx', clientSupported: false, note: 'Requires Python + Blender API backend' },
];

export const ExportCenterPage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const backendCapabilities = useStudioStore((s) => s.backendCapabilities);

  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const liveRecordings = useLibraryStore((s) => s.liveRecordings);
  const loadedLiveMotions = useLibraryStore((s) => s.loadedLiveMotions);
  const exportHistory = useLibraryStore((s) => s.exportHistory);
  const storageError = useLibraryStore((s) => s.storageError);
  const addExportHistory = useLibraryStore((s) => s.addExportHistory);
  const fetchLiveRecordingMotion = useLibraryStore((s) => s.fetchLiveRecordingMotion);

  const activeRecordingId = usePlaybackStore((s) => s.activeRecordingId);

  const availableRecs = useMemo(() => {
    if (mode === 'live') {
      return liveRecordings.map((r) => ({
        id: r.id,
        name: r.name,
        frame_count: r.frame_count,
        fps: 30,
      }));
    }
    return previewRecordings.map((r) => ({
      id: r.id,
      name: r.name,
      frame_count: r.frame_count,
      fps: r.fps,
    }));
  }, [mode, liveRecordings, previewRecordings]);

  const [selectedId, setSelectedId] = useState<string>(activeRecordingId ?? '');
  const effectiveId =
    selectedId && availableRecs.some((r) => r.id === selectedId)
      ? selectedId
      : availableRecs[0]?.id ?? '';

  const selectedMeta = availableRecs.find((r) => r.id === effectiveId) ?? null;

  const [format, setFormat] = useState<ExportFormat>('json');
  const [frameStart, setFrameStart] = useState(0);
  const [frameEnd, setFrameEnd] = useState(119);
  const [fps, setFps] = useState(30);
  const [fileName, setFileName] = useState('motionforge_capture');
  const [includeRaw, setIncludeRaw] = useState(false);
  const [includeConfidence, setIncludeConfidence] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    setExportStatus(null);
    setProgress(null);
    setSelectedId('');
  }, [mode]);

  useEffect(() => {
    if (selectedMeta) {
      setFrameStart(0);
      setFrameEnd(Math.max(0, selectedMeta.frame_count - 1));
      setFps(selectedMeta.fps);
      setFileName(
        selectedMeta.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '') || 'motion_export'
      );
    }
  }, [selectedMeta?.id, selectedMeta?.frame_count, selectedMeta?.fps, selectedMeta?.name]);

  const isFormatAvailable = (fmt: ExportFormat): boolean => {
    if (mode === 'live' && backendStatus === 'connected') {
      return Boolean(backendCapabilities?.exporters?.[fmt]);
    }
    return fmt === 'json' || fmt === 'csv';
  };

  const visibleExportHistory = useMemo(
    () => exportHistory.filter((item) => item.source === mode),
    [exportHistory, mode]
  );

  const handleExport = async () => {
    if (!selectedMeta) return;
    if (!isFormatAvailable(format)) {
      setExportStatus(`${format.toUpperCase()} export is unavailable without the Python backend exporter.`);
      return;
    }

    const safeFps = Math.max(12, Math.min(120, Math.round(fps || selectedMeta.fps)));
    setProgress(25);
    setExportStatus(null);

    if (mode === 'live' && backendStatus === 'connected') {
      try {
        const job = await apiClient.createExport({
          recording_id: selectedMeta.id,
          format,
          options: {
            fps: safeFps,
            frame_start: frameStart,
            frame_end: frameEnd,
            include_raw: includeRaw,
            include_confidence: includeConfidence,
          },
        });
        setProgress(100);
        if (job.download_url) {
          const anchor = document.createElement('a');
          anchor.href = apiClient.getExportDownloadUrl(job.job_id);
          anchor.download = `${fileName}.${format}`;
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
        }
        setExportStatus(`Backend export job ${job.job_id} (${job.state}).`);
      } catch (err) {
        setProgress(null);
        setExportStatus(err instanceof Error ? err.message : 'Backend export failed.');
      }
      return;
    }

    // Strict mode isolation on client-side JSON / CSV export
    let session: RecordingSession | undefined =
      mode === 'preview'
        ? previewRecordings.find((r) => r.id === selectedMeta.id)
        : loadedLiveMotions[selectedMeta.id];
    if (!session && mode === 'live') {
      const meta = liveRecordings.find((r) => r.id === selectedMeta.id);
      if (meta) {
        session = (await fetchLiveRecordingMotion(meta)) ?? undefined;
      }
    }

    if (!session) {
      setProgress(null);
      setExportStatus('Recording motion frames could not be loaded.');
      return;
    }

    setProgress(65);
    const cleanName = `${fileName.trim() || 'motion_export'}.${format}`;
    const safeStart = Math.max(0, Math.min(session.frames.length - 1, frameStart));
    const safeEnd = Math.max(safeStart, Math.min(session.frames.length - 1, frameEnd));
    const opts = {
      fileName: cleanName,
      frameStart: safeStart,
      frameEnd: safeEnd,
      fps: safeFps,
      includeRawLandmarks: includeRaw,
      includeConfidence,
    };

    const resampled = getExportedFrames(session, opts);
    const content =
      format === 'json'
        ? buildJsonExportContent(session, opts)
        : buildCsvExportContent(session, opts);

    const bytes = triggerFileDownload(
      content,
      cleanName,
      format === 'json' ? 'application/json' : 'text/csv'
    );

    const entry = createExportHistoryEntry(
      session,
      format,
      cleanName,
      resampled.length,
      safeFps,
      bytes
    );
    const historySaved = await addExportHistory(entry);
    setProgress(100);
    setExportStatus(
      historySaved
        ? `Downloaded ${cleanName} (${resampled.length}f @ ${safeFps} FPS, ${(bytes / 1024).toFixed(1)} KB).`
        : `Downloaded ${cleanName} (${resampled.length}f @ ${safeFps} FPS), but IndexedDB history persistence failed.`
    );
    window.setTimeout(() => setProgress(null), 1500);
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Download className="h-4 w-4 text-[#FF642E]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
            Export Center
          </span>
          <span className="text-[11px] text-[var(--mf-text-muted)]">
            · {mode === 'preview' ? 'Preview Fixture Exports' : 'Live Motion Exports'}
          </span>
        </div>
      </div>

      {storageError && (
        <div className="flex items-center gap-2 rounded-md border border-[#D93829]/60 bg-[#D93829]/10 px-4 py-2 text-xs text-[#D93829]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{storageError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Configuration */}
        <div className="flex flex-col gap-4 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-4 lg:col-span-7">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-[var(--mf-text)]">Recording</label>
              <Select value={effectiveId} onValueChange={setSelectedId} disabled={availableRecs.length === 0}>
                <SelectTrigger aria-label="Select recording to export">
                  <SelectValue placeholder="No recording available" />
                </SelectTrigger>
                <SelectContent>
                  {availableRecs.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name} ({r.frame_count}f)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="exp-filename" className="text-xs font-medium text-[var(--mf-text)]">
                Output File Name
              </label>
              <input
                id="exp-filename"
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                className="h-8 rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 text-xs text-[var(--mf-text)] focus:outline-none focus:ring-2 focus:ring-[#FF642E]"
              />
            </div>
          </div>

          {/* Format Selector */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-[var(--mf-text)]">Export Format</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FORMAT_OPTIONS.map((opt) => {
                const available = isFormatAvailable(opt.id);
                const selected = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => available && setFormat(opt.id)}
                    disabled={!available}
                    className={`flex flex-col items-start rounded-md border p-3 text-left transition-colors ${
                      !available
                        ? 'border-[var(--mf-border)] bg-[var(--mf-surface)] opacity-55 cursor-not-allowed'
                        : selected
                          ? 'border-[#FF642E] bg-[#FF642E]/10 cursor-pointer'
                          : 'border-[var(--mf-border)] bg-[var(--mf-bg)] hover:border-[var(--mf-border-strong)] cursor-pointer'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
                        {opt.label}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[var(--mf-text-muted)]">
                        {available ? opt.ext : 'Unavailable'}
                      </span>
                    </div>
                    <span className="mt-1 text-[11px] text-[var(--mf-text-muted)]">{opt.note}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Range & Options */}
          <div className="grid grid-cols-3 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="exp-start" className="text-[11px] text-[var(--mf-text-muted)]">
                Start Frame
              </label>
              <input
                id="exp-start"
                type="number"
                min={0}
                max={Math.max(0, (selectedMeta?.frame_count ?? 1) - 1)}
                value={frameStart}
                onChange={(e) => setFrameStart(Number(e.target.value))}
                className="h-8 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2 font-mono-tabular text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="exp-end" className="text-[11px] text-[var(--mf-text-muted)]">
                End Frame
              </label>
              <input
                id="exp-end"
                type="number"
                min={frameStart}
                max={Math.max(0, (selectedMeta?.frame_count ?? 1) - 1)}
                value={frameEnd}
                onChange={(e) => setFrameEnd(Number(e.target.value))}
                className="h-8 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2 font-mono-tabular text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="exp-fps" className="text-[11px] text-[var(--mf-text-muted)]">
                Resample Rate (FPS)
              </label>
              <input
                id="exp-fps"
                type="number"
                min={12}
                max={120}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="h-8 rounded border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2 font-mono-tabular text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-[var(--mf-border)] pt-3 text-xs">
            <div className="flex items-center gap-2">
              <Switch id="exp-raw" checked={includeRaw} onCheckedChange={setIncludeRaw} />
              <label htmlFor="exp-raw">Include Raw Landmarks</label>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="exp-conf" checked={includeConfidence} onCheckedChange={setIncludeConfidence} />
              <label htmlFor="exp-conf">Include Confidence Scores</label>
            </div>
          </div>

          {progress !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--mf-border)]">
              <div
                className="h-full bg-[#FF642E] transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {exportStatus && (
            <div className="flex items-center gap-2 text-xs text-[var(--mf-text)]">
              {exportStatus.includes('Downloaded') || exportStatus.includes('job') ? (
                <CheckCircle2 className="h-4 w-4 text-[#4D8B16] dark:text-[#B9F568]" />
              ) : (
                <AlertCircle className="h-4 w-4 text-[#FF642E]" />
              )}
              <span>{exportStatus}</span>
            </div>
          )}

          <div className="flex justify-end">
            <Button
              variant="primary"
              size="md"
              disabled={!selectedMeta || !isFormatAvailable(format)}
              onClick={() => void handleExport()}
            >
              <Download className="h-3.5 w-3.5" />
              Export {format.toUpperCase()}
            </Button>
          </div>
        </div>

        {/* Export History */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] lg:col-span-5">
          <div className="border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
            <h3 className="font-display text-xs font-semibold text-[var(--mf-text)]">
              Export History ({mode === 'preview' ? 'Preview' : 'Live'})
            </h3>
          </div>
          {visibleExportHistory.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-[var(--mf-text-muted)]">
              No {mode === 'preview' ? 'preview' : 'live'} exports generated yet in this workspace.
            </div>
          ) : (
            <div className="flex-1 divide-y divide-[var(--mf-border)] overflow-y-auto">
              {visibleExportHistory.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--mf-text)]">{item.file_name}</div>
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                      {item.format.toUpperCase()} · {item.frame_count}f @ {item.fps} FPS · {(item.size_bytes / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-[var(--mf-text-subtle)]">
                    {new Date(item.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
