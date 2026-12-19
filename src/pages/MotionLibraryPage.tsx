import React, { useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Film,
  FolderKanban,
  Grid,
  List,
  Play,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';

export const MotionLibraryPage: React.FC = () => {
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const setPage = useStudioStore((s) => s.setPage);

  const previewRecordings = useLibraryStore((s) => s.previewRecordings);
  const liveRecordings = useLibraryStore((s) => s.liveRecordings);
  const loadingLive = useLibraryStore((s) => s.loadingLive);
  const liveLoadError = useLibraryStore((s) => s.liveLoadError);
  const storageError = useLibraryStore((s) => s.storageError);
  const fetchLiveRecordings = useLibraryStore((s) => s.fetchLiveRecordings);
  const fetchLiveRecordingMotion = useLibraryStore((s) => s.fetchLiveRecordingMotion);
  const renamePreviewRecording = useLibraryStore((s) => s.renamePreviewRecording);
  const deletePreviewRecording = useLibraryStore((s) => s.deletePreviewRecording);
  const renameLiveRecording = useLibraryStore((s) => s.renameLiveRecording);
  const deleteLiveRecording = useLibraryStore((s) => s.deleteLiveRecording);

  const loadRecordingFrames = usePlaybackStore((s) => s.loadRecordingFrames);

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'duration'>('newest');
  const [durationFilter, setDurationFilter] = useState<'all' | 'short' | 'long'>('all');

  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const normalizedItems = useMemo(() => {
    const raw =
      mode === 'preview'
        ? previewRecordings.map((r) => ({
            id: r.id,
            name: r.name,
            duration_ms: r.duration_ms,
            frame_count: r.frame_count,
            created_at: r.created_at,
            source: 'preview' as const,
          }))
        : liveRecordings.map((r) => ({
            id: r.id,
            name: r.name,
            duration_ms: r.duration_ms,
            frame_count: r.frame_count,
            created_at: r.created_at,
            source: 'live' as const,
          }));

    return raw
      .filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()))
      .filter((item) => {
        if (durationFilter === 'short') return item.duration_ms < 4200;
        if (durationFilter === 'long') return item.duration_ms >= 4200;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'duration') return b.duration_ms - a.duration_ms;
        return b.created_at.localeCompare(a.created_at);
      });
  }, [mode, previewRecordings, liveRecordings, search, sortBy, durationFilter]);

  const handleOpenInEditor = async (id: string, navigateTo: 'animation-editor' | 'export') => {
    if (mode === 'preview') {
      const rec = previewRecordings.find((r) => r.id === id);
      if (rec) {
        loadRecordingFrames(
          rec.id,
          rec.frames.length,
          rec.fps,
          Math.round((rec.trim_start_ms / 1000) * rec.fps),
          Math.round((rec.trim_end_ms / 1000) * rec.fps),
          rec.smoothing_applied
        );
        setPage(navigateTo);
      }
    } else {
      const meta = liveRecordings.find((r) => r.id === id);
      if (!meta) return;
      const loaded = await fetchLiveRecordingMotion(meta);
      if (loaded) {
        loadRecordingFrames(loaded.id, loaded.frames.length, loaded.fps);
        setPage(navigateTo);
      }
    }
  };

  const confirmRename = async () => {
    if (!renameTarget) return;
    setActionError(null);
    if (mode === 'preview') {
      const ok = await renamePreviewRecording(renameTarget.id, renameTarget.name);
      if (!ok) {
        setActionError(useLibraryStore.getState().storageError || 'Failed to rename recording in IndexedDB.');
      }
    } else {
      try {
        await renameLiveRecording(renameTarget.id, renameTarget.name);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to rename backend recording.');
      }
    }
    setRenameTarget(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setActionError(null);
    if (mode === 'preview') {
      const ok = await deletePreviewRecording(deleteTarget.id);
      if (!ok) {
        setActionError(useLibraryStore.getState().storageError || 'Failed to delete recording from IndexedDB.');
      }
    } else {
      try {
        await deleteLiveRecording(deleteTarget.id);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete backend recording.');
      }
    }
    setDeleteTarget(null);
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <FolderKanban className="h-4 w-4 text-[#FF642E]" />
          <span className="font-display text-xs font-semibold text-[var(--mf-text)]">
            Motion Library
          </span>
          <span className="text-[11px] text-[var(--mf-text-muted)]">
            · {mode === 'preview' ? 'Local IndexedDB (Demo)' : 'Python Backend SQLite (Live)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--mf-text-subtle)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recordings..."
              aria-label="Search recordings"
              className="h-7 w-44 rounded-md border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] pl-8 pr-2.5 text-xs text-[var(--mf-text)] placeholder:text-[var(--mf-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[#FF642E]"
            />
          </div>

          <Select value={durationFilter} onValueChange={(v) => setDurationFilter(v as typeof durationFilter)}>
            <SelectTrigger className="h-7 w-28 text-[11px]" aria-label="Filter duration">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Lengths</SelectItem>
              <SelectItem value="short">&lt; 4.2s</SelectItem>
              <SelectItem value="long">&ge; 4.2s</SelectItem>
            </SelectContent>
          </Select>

          <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
            <SelectTrigger className="h-7 w-28 text-[11px]" aria-label="Sort recordings">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest</SelectItem>
              <SelectItem value="name">Name</SelectItem>
              <SelectItem value="duration">Duration</SelectItem>
            </SelectContent>
          </Select>

          {mode === 'live' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={backendStatus !== 'connected' || loadingLive}
              onClick={() => void fetchLiveRecordings()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLive ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          )}

          <div className="flex items-center rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] p-0.5">
            <Button
              size="icon-sm"
              variant={viewMode === 'grid' ? 'primary' : 'ghost'}
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
            >
              <Grid className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon-sm"
              variant={viewMode === 'list' ? 'primary' : 'ghost'}
              onClick={() => setViewMode('list')}
              aria-label="List view"
            >
              <List className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {(actionError || (mode === 'preview' && storageError)) && (
        <div className="rounded-md border border-[#D93829]/60 bg-[#D93829]/10 px-4 py-2 text-xs text-[#D93829]">
          {actionError ?? storageError}
        </div>
      )}

      {/* Content */}
      {mode === 'live' && backendStatus !== 'connected' ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-8 text-center">
          <p className="font-display text-sm font-semibold text-[var(--mf-text)]">
            Live Library Requires Python Backend
          </p>
          <p className="mt-1 max-w-sm text-xs text-[var(--mf-text-muted)]">
            {liveLoadError ||
              'Connect the local FastAPI + SQLite server to browse live motion capture recordings. Preview recordings remain isolated in Preview mode.'}
          </p>
        </div>
      ) : normalizedItems.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)] p-8 text-center">
          <Film className="h-8 w-8 text-[var(--mf-text-subtle)] mb-2" />
          <p className="font-display text-sm font-semibold text-[var(--mf-text)]">
            No Recordings Found
          </p>
          <p className="mt-1 max-w-sm text-xs text-[var(--mf-text-muted)]">
            Adjust your search filter or save a new recording from Live Capture Studio.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {normalizedItems.map((item) => (
            <div
              key={item.id}
              className="flex flex-col overflow-hidden rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)]"
            >
              {/* Thumbnail */}
              <div className="flex h-32 items-center justify-between bg-[#151517] px-5 border-b border-[var(--mf-border)]">
                <svg viewBox="0 0 80 80" className="h-24 w-24" fill="none">
                  <circle cx="40" cy="18" r="5" stroke="#FF642E" strokeWidth="2" />
                  <path
                    d="M40 23v22m0-17-13 10m13-10 13 10M40 45l-9 21m9-21 10 20"
                    stroke="#B9F568"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <div className="text-right font-mono-tabular text-[11px] text-[#B0AEA8]">
                  <div>{(item.duration_ms / 1000).toFixed(2)}s</div>
                  <div>{item.frame_count} frames</div>
                  <div className="text-[#FF642E]">{item.source === 'preview' ? 'Demo' : 'Live'}</div>
                </div>
              </div>

              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                <div>
                  <h3 className="truncate font-display text-xs font-semibold text-[var(--mf-text)]">
                    {item.name}
                  </h3>
                  <div className="mt-1 font-mono-tabular text-[11px] text-[var(--mf-text-muted)]">
                    {new Date(item.created_at).toLocaleDateString()} · {item.frame_count} frames
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    className="flex-1"
                    onClick={() => void handleOpenInEditor(item.id, 'animation-editor')}
                  >
                    <Play className="h-3 w-3" />
                    Open in Editor
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="secondary"
                    aria-label="Export recording"
                    onClick={() => void handleOpenInEditor(item.id, 'export')}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="secondary"
                    aria-label="Rename recording"
                    onClick={() => setRenameTarget({ id: item.id, name: item.name })}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="secondary"
                    aria-label="Delete recording"
                    onClick={() => setDeleteTarget({ id: item.id, name: item.name })}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#D93829]" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--mf-border)] bg-[var(--mf-surface-elevated)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--mf-border)] bg-[var(--mf-surface)] text-[11px] text-[var(--mf-text-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium text-right">Duration</th>
                <th className="px-4 py-2.5 font-medium text-right">Frames</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--mf-border)]">
              {normalizedItems.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--mf-surface)]">
                  <td className="px-4 py-2.5 font-medium text-[var(--mf-text)]">{item.name}</td>
                  <td className="px-4 py-2.5 text-[var(--mf-text-muted)]">
                    {item.source === 'preview' ? 'Preview Demo' : 'Live SQLite'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-tabular">
                    {(item.duration_ms / 1000).toFixed(2)}s
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-tabular">{item.frame_count}</td>
                  <td className="px-4 py-2.5 font-mono-tabular text-[var(--mf-text-muted)]">
                    {new Date(item.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleOpenInEditor(item.id, 'animation-editor')}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleOpenInEditor(item.id, 'export')}
                      >
                        Export
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Rename"
                        onClick={() => setRenameTarget({ id: item.id, name: item.name })}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete"
                        onClick={() => setDeleteTarget({ id: item.id, name: item.name })}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#D93829]" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Rename Dialog */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Recording</DialogTitle>
            <DialogDescription>Enter a new name for this motion capture recording.</DialogDescription>
          </DialogHeader>
          <input
            type="text"
            value={renameTarget?.name ?? ''}
            onChange={(e) =>
              setRenameTarget((prev) => (prev ? { ...prev, name: e.target.value } : null))
            }
            className="mt-3 h-9 w-full rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] px-3 text-xs text-[var(--mf-text)] focus:outline-none focus:ring-2 focus:ring-[#FF642E]"
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void confirmRename()}>
              Save Name
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Recording</DialogTitle>
            <DialogDescription>
              Permanently remove &ldquo;{deleteTarget?.name}&rdquo;? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()}>
              Delete Recording
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
