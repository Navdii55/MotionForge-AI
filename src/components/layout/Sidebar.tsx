import React from 'react';
import {
  Activity,
  Bone,
  Camera,
  Download,
  Film,
  FolderKanban,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  UserCheck,
} from 'lucide-react';
import type { AppPage } from '@/src/types/studio';
import { useStudioStore } from '@/src/stores/useStudioStore';
import { Tooltip } from '@/src/components/ui/tooltip';
import { cn } from '@/src/utils/cn';

export interface NavItem {
  id: AppPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'workspace', label: 'Workspace', icon: LayoutDashboard },
  { id: 'live-capture', label: 'Live Capture', icon: Camera },
  { id: 'skeleton', label: '3D Skeleton', icon: Bone },
  { id: 'avatar-studio', label: 'Avatar Studio', icon: UserCheck },
  { id: 'animation-editor', label: 'Animation Editor', icon: Film },
  { id: 'analytics', label: 'Motion Analytics', icon: Activity },
  { id: 'library', label: 'Motion Library', icon: FolderKanban },
  { id: 'export', label: 'Export Center', icon: Download },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const activePage = useStudioStore((s) => s.activePage);
  const sidebarCollapsed = useStudioStore((s) => s.sidebarCollapsed);
  const setPage = useStudioStore((s) => s.setPage);
  const setSidebarCollapsed = useStudioStore((s) => s.setSidebarCollapsed);

  return (
    <aside
      aria-label="Primary Studio Navigation"
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-[var(--mf-border)] bg-[var(--mf-surface)] transition-[width] duration-200 ease-out select-none',
        sidebarCollapsed ? 'w-14' : 'w-52'
      )}
    >
      <nav className="flex flex-1 flex-col gap-1 p-2 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          const btn = (
            <button
              key={item.id}
              type="button"
              onClick={() => setPage(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E] cursor-pointer',
                active
                  ? 'bg-[#FF642E] text-white'
                  : 'text-[var(--mf-text-muted)] hover:bg-[var(--mf-surface-elevated)] hover:text-[var(--mf-text)]',
                sidebarCollapsed && 'justify-center px-0'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
            </button>
          );

          return sidebarCollapsed ? (
            <Tooltip key={item.id} content={item.label} side="right">
              {btn}
            </Tooltip>
          ) : (
            btn
          );
        })}
      </nav>

      <div className="border-t border-[var(--mf-border)] p-2">
        <Tooltip content={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} side="right">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-xs text-[var(--mf-text-muted)] hover:bg-[var(--mf-surface-elevated)] hover:text-[var(--mf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF642E] cursor-pointer',
              sidebarCollapsed && 'justify-center px-0'
            )}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
                <span className="truncate">Collapse</span>
              </>
            )}
          </button>
        </Tooltip>
      </div>
    </aside>
  );
};
