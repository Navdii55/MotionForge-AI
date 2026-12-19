import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sidebar } from '@/src/components/layout/Sidebar';
import { TopBar } from '@/src/components/layout/TopBar';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const activePage = useStudioStore((s) => s.activePage);
  const uiAnimations = useSettingsStore((s) => s.uiAnimations);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--mf-bg)] text-[var(--mf-text)]">
      <TopBar />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activePage}
              initial={uiAnimations ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={uiAnimations ? { opacity: 0, y: -4 } : undefined}
              transition={{ duration: uiAnimations ? 0.14 : 0, ease: [0.16, 1, 0.3, 1] }}
              className="h-full w-full overflow-hidden"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
};
