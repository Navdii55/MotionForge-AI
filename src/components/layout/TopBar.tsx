import React, { useEffect, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { NAV_ITEMS } from '@/src/components/layout/Sidebar';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { Button } from '@/src/components/ui/button';
import { Tooltip } from '@/src/components/ui/tooltip';
import { cn } from '@/src/utils/cn';

export const TopBar: React.FC = () => {
  const activePage = useStudioStore((s) => s.activePage);
  const mode = useStudioStore((s) => s.mode);
  const backendStatus = useStudioStore((s) => s.backendStatus);
  const setMode = useStudioStore((s) => s.setMode);
  const avatarModeOpen = useStudioStore((s) => s.activePage === 'avatar-studio' && s.avatarMode);
  const setAvatarMode = useStudioStore((s) => s.setAvatarMode);
  const setPage = useStudioStore((s) => s.setPage);
  const checkBackendHealth = useStudioStore((s) => s.checkBackendHealth);

  const theme = useSettingsStore((s) => s.theme);
  const updateSetting = useSettingsStore((s) => s.updateSetting);

  const [isDocFullscreen, setIsDocFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsDocFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if iframe restricts document fullscreen
    }
  };

  const currentPageLabel = NAV_ITEMS.find((n) => n.id === activePage)?.label ?? 'Studio';

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--mf-border)] bg-[var(--mf-surface)] px-3.5 select-none">
      {/* Left: Brand & Current Workspace Page */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => setPage('workspace')}
          className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E] rounded-sm cursor-pointer shrink-0"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded bg-[#FF642E] text-white">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.3">
              <circle cx="12" cy="5" r="2.2" />
              <path d="M12 7.5v6.5m0 0-3.5 6m3.5-6 3.5 6M6 11l6-2 6 2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="font-display text-sm font-bold tracking-tight text-[var(--mf-text)] whitespace-nowrap">
            MotionForge AI
          </span>
        </button>

        <span className="text-[var(--mf-border-strong)]" aria-hidden="true">
          /
        </span>

        <span className="text-xs font-medium text-[var(--mf-text-muted)] truncate whitespace-nowrap">
          {currentPageLabel}
        </span>
      </div>

      {/* Center: Global Live AI / Preview Mode Switch */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          role="group"
          aria-label="Capture Engine Mode"
          className="flex items-center rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] p-0.5"
        >
          <button
            type="button"
            onClick={() => void setMode('preview')}
            className={cn(
              'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E]',
              mode === 'preview'
                ? 'bg-[var(--mf-surface-elevated)] text-[var(--mf-text)]'
                : 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)]'
            )}
          >
            Preview Mode
          </button>
          <button
            type="button"
            onClick={() => void setMode('live')}
            className={cn(
              'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E]',
              mode === 'live'
                ? 'bg-[#FF642E] text-white'
                : 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)]'
            )}
          >
            Live AI
          </button>
        </div>
        <button
          type="button"
          aria-pressed={avatarModeOpen}
          onClick={() => setAvatarMode(!avatarModeOpen)}
          className={cn(
            'rounded-md border border-[var(--mf-border)] px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E]',
            avatarModeOpen ? 'bg-[#FF642E] text-white' : 'text-[var(--mf-text-muted)] hover:text-[var(--mf-text)]',
          )}
        >
          Avatar Mode
        </button>
      </div>

      {/* Right: Backend Connection Status, Theme, Fullscreen, Settings */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden sm:flex items-center gap-1.5 rounded-md border border-[var(--mf-border)] bg-[var(--mf-bg)] px-2.5 py-1 text-[11px]">
          {backendStatus === 'connected' ? (
            <>
              <Wifi className="h-3.5 w-3.5 text-[#4D8B16] dark:text-[#B9F568]" />
              <span className="font-medium text-[#4D8B16] dark:text-[#B9F568] whitespace-nowrap">
                Python Connected
              </span>
            </>
          ) : backendStatus === 'checking' ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--mf-text-muted)]" />
              <span className="text-[var(--mf-text-muted)] whitespace-nowrap">Checking Backend</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5 text-[var(--mf-text-subtle)]" />
              <span className="text-[var(--mf-text-muted)] whitespace-nowrap">
                {mode === 'live' ? 'Backend Offline' : 'Local Preview'}
              </span>
              {mode === 'live' && (
                <button
                  type="button"
                  onClick={() => void checkBackendHealth()}
                  className="ml-1 text-[#FF642E] hover:underline font-medium cursor-pointer"
                >
                  Retry
                </button>
              )}
            </>
          )}
        </div>

        <Tooltip content={theme === 'dark' ? 'Switch to Ivory Light theme' : 'Switch to Graphite Dark theme'}>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => updateSetting('theme', theme === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </Tooltip>

        <Tooltip content={isDocFullscreen ? 'Exit fullscreen' : 'Fullscreen studio'}>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => void toggleFullscreen()}
            aria-label="Toggle fullscreen"
          >
            {isDocFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        </Tooltip>

        <Tooltip content="Studio Settings">
          <Button
            size="icon-sm"
            variant={activePage === 'settings' ? 'primary' : 'ghost'}
            onClick={() => setPage('settings')}
            aria-label="Open settings"
          >
            <Settings className="h-4 w-4" />
          </Button>
        </Tooltip>
      </div>
    </header>
  );
};
