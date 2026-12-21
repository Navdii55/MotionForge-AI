import { useEffect } from 'react';
import { cancelLiveChecks, releaseOwnedCamera } from '@/src/services/liveCapture';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { useStudioStore } from '@/src/stores/useStudioStore';

export function useBackendHealth() {
  const mode = useStudioStore((s) => s.mode);
  const backendUrl = useSettingsStore((s) => s.backendUrl);
  useEffect(() => {
    if (mode !== 'live') return;
    const controller = new AbortController();
    const tick = async () => {
      const studio = useStudioStore.getState();
      await studio.pollLive(controller.signal);
    };
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await tick();
      if (!controller.signal.aborted) timer = setTimeout(poll, 650);
    };
    const check = () => void useStudioStore.getState().checkBackendHealth();
    check();
    void poll();
    const health = setInterval(check, 4000);
    const unload = () => {
      useStudioStore.getState().closeLiveTransport();
      releaseOwnedCamera();
    };
    window.addEventListener('pagehide', unload);
    return () => {
      controller.abort();
      cancelLiveChecks();
      clearInterval(health);
      clearTimeout(timer);
      window.removeEventListener('pagehide', unload);
      useStudioStore.getState().closeLiveTransport();
      releaseOwnedCamera();
    };
  }, [mode, backendUrl]);
}
