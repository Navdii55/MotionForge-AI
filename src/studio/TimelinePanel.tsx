import React, { useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Repeat,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { Button } from '@/src/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/src/components/ui/select';
import { Tooltip } from '@/src/components/ui/tooltip';

interface TimelinePanelProps {
  compact?: boolean;
  showTracks?: boolean;
  sourceLabel?: 'Preview Demo' | 'Live AI';
}

function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const millis = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  compact = false,
  showTracks = true,
  sourceLabel = 'Preview Demo',
}) => {
  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const currentFrameIndex = usePlaybackStore((s) => s.currentFrameIndex);
  const totalFrames = usePlaybackStore((s) => s.totalFrames);
  const fps = usePlaybackStore((s) => s.fps);
  const playbackSpeed = usePlaybackStore((s) => s.playbackSpeed);
  const loop = usePlaybackStore((s) => s.loop);
  const trimStartFrame = usePlaybackStore((s) => s.trimStartFrame);
  const trimEndFrame = usePlaybackStore((s) => s.trimEndFrame);
  const timelineZoom = usePlaybackStore((s) => s.timelineZoom);

  const togglePlay = usePlaybackStore((s) => s.togglePlay);
  const stopPlayback = usePlaybackStore((s) => s.stopPlayback);
  const stepFrame = usePlaybackStore((s) => s.stepFrame);
  const setFrameIndex = usePlaybackStore((s) => s.setFrameIndex);
  const setPlaybackSpeed = usePlaybackStore((s) => s.setPlaybackSpeed);
  const setLoop = usePlaybackStore((s) => s.setLoop);
  const setTrimRange = usePlaybackStore((s) => s.setTrimRange);
  const setTimelineZoom = usePlaybackStore((s) => s.setTimelineZoom);

  const trackRef = useRef<HTMLDivElement | null>(null);

  const maxFrame = Math.max(1, totalFrames - 1);
  const currentInt = Math.round(currentFrameIndex);
  const currentMs = (currentInt / Math.max(1, fps)) * 1000;
  const totalMs = (maxFrame / Math.max(1, fps)) * 1000;

  const frameToPct = (f: number) => (f / maxFrame) * 100;

  const startDrag = (kind: 'playhead' | 'trimStart' | 'trimEnd', e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const el = trackRef.current;
    if (!el) return;

    const updateFromClientX = (clientX: number, pushHistory: boolean) => {
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const frame = Math.round(ratio * maxFrame);
      if (kind === 'playhead') {
        setFrameIndex(frame);
      } else if (kind === 'trimStart') {
        setTrimRange(Math.min(frame, trimEndFrame - 1), trimEndFrame, pushHistory);
      } else {
        setTrimRange(trimStartFrame, Math.max(frame, trimStartFrame + 1), pushHistory);
      }
    };

    updateFromClientX(e.clientX, true);

    const onMove = (moveEvent: PointerEvent) => {
      updateFromClientX(moveEvent.clientX, false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const tracks = [
    { name: 'Body (33)', active: true, color: '#FF642E' },
    { name: 'Left Hand', active: true, color: '#B9F568' },
    { name: 'Right Hand', active: true, color: '#B9F568' },
    { name: 'Face', active: true, color: '#D4A853' },
    { name: 'Root Motion', active: true, color: '#9E9D98' },
  ];

  const keyframeTicks = Array.from({ length: 13 }, (_, idx) => Math.round((idx / 12) * maxFrame));

  return (
    <div className="flex flex-col border-t border-[var(--mf-border)] bg-[var(--mf-surface)]">
      {/* Transport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--mf-border)] px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Tooltip content="Play / Pause (Space)">
            <Button
              size="icon-sm"
              variant="primary"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause animation' : 'Play animation'}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </Button>
          </Tooltip>

          <Tooltip content="Stop & Rewind">
            <Button size="icon-sm" variant="secondary" onClick={stopPlayback} aria-label="Stop animation">
              <Square className="h-3 w-3" />
            </Button>
          </Tooltip>

          <Tooltip content="Previous Frame (Left Arrow)">
            <Button size="icon-sm" variant="secondary" onClick={() => stepFrame(-1)} aria-label="Previous frame">
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <Tooltip content="Next Frame (Right Arrow)">
            <Button size="icon-sm" variant="secondary" onClick={() => stepFrame(1)} aria-label="Next frame">
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          <div className="ml-2 flex items-center gap-2 font-mono-tabular text-xs">
            <span className="font-semibold text-[var(--mf-text)]">{formatTimeMs(currentMs)}</span>
            <span className="text-[var(--mf-text-subtle)]">/</span>
            <span className="text-[var(--mf-text-muted)]">{formatTimeMs(totalMs)}</span>
            <span className="text-[var(--mf-text-subtle)]">·</span>
            <span className="text-[var(--mf-text-muted)]">
              F {currentInt} / {maxFrame}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--mf-text-muted)]">{sourceLabel}</span>

          <Select value={String(playbackSpeed)} onValueChange={(v) => setPlaybackSpeed(Number(v))}>
            <SelectTrigger className="h-7 w-20 text-[11px]" aria-label="Playback speed">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0.25">0.25x</SelectItem>
              <SelectItem value="0.5">0.5x</SelectItem>
              <SelectItem value="1">1.0x</SelectItem>
              <SelectItem value="1.5">1.5x</SelectItem>
              <SelectItem value="2">2.0x</SelectItem>
            </SelectContent>
          </Select>

          <Tooltip content={loop ? 'Loop enabled' : 'Loop disabled'}>
            <Button
              size="icon-sm"
              variant={loop ? 'primary' : 'secondary'}
              onClick={() => setLoop(!loop)}
              aria-label="Toggle loop playback"
            >
              <Repeat className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>

          {!compact && (
            <div className="flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setTimelineZoom(timelineZoom - 0.5)}
                disabled={timelineZoom <= 1}
                aria-label="Zoom out timeline"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </Button>
              <span className="font-mono-tabular text-[11px] text-[var(--mf-text-muted)] w-8 text-center">
                {timelineZoom.toFixed(1)}x
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setTimelineZoom(timelineZoom + 0.5)}
                disabled={timelineZoom >= 4}
                aria-label="Zoom in timeline"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Scrub & Trim Bar + Multi-Track Keyframes */}
      <div className="overflow-x-auto px-3 py-2">
        <div style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}>
          {/* Ruler & Scrubbing Track */}
          <div
            ref={trackRef}
            onPointerDown={(e) => startDrag('playhead', e)}
            className="relative h-7 cursor-pointer rounded bg-[var(--mf-surface-elevated)] border border-[var(--mf-border)] select-none"
          >
            {/* Active Trim Region */}
            <div
              className="absolute top-0 bottom-0 bg-[#FF642E]/12 border-x border-[#FF642E]/60"
              style={{
                left: `${frameToPct(trimStartFrame)}%`,
                width: `${Math.max(1, frameToPct(trimEndFrame - trimStartFrame))}%`,
              }}
            />

            {/* Trim Start Handle */}
            <div
              role="slider"
              aria-label="Trim start handle"
              aria-valuenow={trimStartFrame}
              aria-valuemin={0}
              aria-valuemax={trimEndFrame - 1}
              onPointerDown={(e) => startDrag('trimStart', e)}
              style={{ left: `${frameToPct(trimStartFrame)}%` }}
              className="absolute top-0 bottom-0 z-20 w-2 -translate-x-1/2 cursor-ew-resize bg-[#FF642E] hover:bg-[#FF7849]"
              title={`Trim In: Frame ${trimStartFrame}`}
            />

            {/* Trim End Handle */}
            <div
              role="slider"
              aria-label="Trim end handle"
              aria-valuenow={trimEndFrame}
              aria-valuemin={trimStartFrame + 1}
              aria-valuemax={maxFrame}
              onPointerDown={(e) => startDrag('trimEnd', e)}
              style={{ left: `${frameToPct(trimEndFrame)}%` }}
              className="absolute top-0 bottom-0 z-20 w-2 -translate-x-1/2 cursor-ew-resize bg-[#FF642E] hover:bg-[#FF7849]"
              title={`Trim Out: Frame ${trimEndFrame}`}
            />

            {/* Frame Ticks */}
            {keyframeTicks.map((tick) => (
              <div
                key={tick}
                style={{ left: `${frameToPct(tick)}%` }}
                className="pointer-events-none absolute top-0 bottom-0 flex flex-col justify-between py-0.5"
              >
                <div className="h-1.5 w-px bg-[var(--mf-border-strong)]" />
                <span className="-translate-x-1/2 font-mono-tabular text-[9px] text-[var(--mf-text-subtle)]">
                  {tick}
                </span>
              </div>
            ))}

            {/* Playhead */}
            <div
              style={{ left: `${frameToPct(currentFrameIndex)}%` }}
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 -translate-x-1/2 bg-[#B9F568]"
            >
              <div className="mx-auto -mt-0.5 h-2.5 w-2.5 -translate-x-1 rotate-45 bg-[#B9F568]" />
            </div>
          </div>

          {/* Tracks */}
          {showTracks && (
            <div className="mt-1.5 flex flex-col gap-1">
              {tracks.map((tr, rowIdx) => (
                <div key={tr.name} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-[11px] text-[var(--mf-text-muted)] truncate">
                    {tr.name}
                  </span>
                  <div className="relative h-4 flex-1 rounded-sm bg-[var(--mf-bg)] border border-[var(--mf-border)]">
                    <div
                      className="absolute top-0.5 bottom-0.5 rounded-[2px] opacity-25"
                      style={{
                        left: `${frameToPct(trimStartFrame)}%`,
                        width: `${Math.max(1, frameToPct(trimEndFrame - trimStartFrame))}%`,
                        backgroundColor: tr.color,
                      }}
                    />
                    {keyframeTicks
                      .filter((t) => t >= trimStartFrame && t <= trimEndFrame)
                      .map((t, kIdx) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setFrameIndex(t)}
                          style={{
                            left: `${frameToPct(t)}%`,
                            backgroundColor: tr.color,
                            opacity: (kIdx + rowIdx) % 2 === 0 ? 0.95 : 0.65,
                          }}
                          className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-pointer"
                          title={`${tr.name} keyframe @ frame ${t}`}
                        />
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
