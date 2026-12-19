/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { AppShell } from '@/src/components/layout/AppShell';
import { TooltipProvider } from '@/src/components/ui/tooltip';
import { useBackendHealth } from '@/src/hooks/useBackendHealth';
import { useKeyboardShortcuts } from '@/src/hooks/useKeyboardShortcuts';
import { AnimationEditorPage } from '@/src/pages/AnimationEditorPage';
import { AvatarStudioPage } from '@/src/pages/AvatarStudioPage';
import { ExportCenterPage } from '@/src/pages/ExportCenterPage';
import { LiveCapturePage } from '@/src/pages/LiveCapturePage';
import { MotionAnalyticsPage } from '@/src/pages/MotionAnalyticsPage';
import { MotionLibraryPage } from '@/src/pages/MotionLibraryPage';
import { SettingsPage } from '@/src/pages/SettingsPage';
import { SkeletonStudioPage } from '@/src/pages/SkeletonStudioPage';
import { WorkspacePage } from '@/src/pages/WorkspacePage';
import { useLibraryStore } from '@/src/stores/useLibraryStore';
import { applyThemeToDom, useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';

export default function App() {
  const activePage = useStudioStore((s) => s.activePage);
  const theme = useSettingsStore((s) => s.theme);
  const defaultAvatar = useSettingsStore((s) => s.defaultAvatar);
  const initializeLibrary = useLibraryStore((s) => s.initializeLibrary);

  useBackendHealth();
  useKeyboardShortcuts();

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    void initializeLibrary();
    useStudioStore.getState().setAvatarConfig('selectedAvatarId', defaultAvatar);
  }, [initializeLibrary, defaultAvatar]);

  const renderPage = () => {
    switch (activePage) {
      case 'workspace':
        return <WorkspacePage />;
      case 'live-capture':
        return <LiveCapturePage />;
      case 'skeleton':
        return <SkeletonStudioPage />;
      case 'avatar-studio':
        return <AvatarStudioPage />;
      case 'animation-editor':
        return <AnimationEditorPage />;
      case 'analytics':
        return <MotionAnalyticsPage />;
      case 'library':
        return <MotionLibraryPage />;
      case 'export':
        return <ExportCenterPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <LiveCapturePage />;
    }
  };

  return (
    <TooltipProvider>
      <AppShell>{renderPage()}</AppShell>
    </TooltipProvider>
  );
}
