import { useEffect } from 'react';
import { apiClient } from '@/src/services/apiClient';
import { useStudioStore } from '@/src/stores/useStudioStore';

export function useBackendHealth() {
  const mode = useStudioStore((s) => s.mode);
  const liveCaptureActive = useStudioStore((s) => s.liveCaptureActive);
  const checkBackendHealth = useStudioStore((s) => s.checkBackendHealth);

  useEffect(() => {
    if (mode !== 'live') return;
    void checkBackendHealth();
    const id = window.setInterval(() => {
      void checkBackendHealth();
    }, 10000);
    return () => window.clearInterval(id);
  }, [mode, checkBackendHealth]);

  useEffect(() => {
    if (mode !== 'live' || !liveCaptureActive) return;
    const id = window.setInterval(async () => {
      try {
        const metrics = await apiClient.getSystemMetrics();
        useStudioStore.setState({ liveMetrics: metrics });
      } catch {
        // Ignore transient metric poll failures
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [mode, liveCaptureActive]);
}
