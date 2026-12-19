import { useEffect } from 'react';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { useStudioStore } from '@/src/stores/useStudioStore';

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (event.code === 'Escape') {
        const st = useStudioStore.getState();
        if (st.fullscreenTarget !== 'none') {
          st.setFullscreenTarget('none');
        }
        return;
      }

      if (event.code === 'Space') {
        const page = useStudioStore.getState().activePage;
        if (
          page === 'live-capture' ||
          page === 'animation-editor' ||
          page === 'skeleton' ||
          page === 'avatar-studio'
        ) {
          event.preventDefault();
          usePlaybackStore.getState().togglePlay();
        }
      }

      if (event.code === 'ArrowLeft') {
        const page = useStudioStore.getState().activePage;
        if (page === 'animation-editor' || page === 'skeleton') {
          event.preventDefault();
          usePlaybackStore.getState().stepFrame(-1);
        }
      }

      if (event.code === 'ArrowRight') {
        const page = useStudioStore.getState().activePage;
        if (page === 'animation-editor' || page === 'skeleton') {
          event.preventDefault();
          usePlaybackStore.getState().stepFrame(1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
