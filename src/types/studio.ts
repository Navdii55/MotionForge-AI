export type AppPage =
  | 'workspace'
  | 'live-capture'
  | 'skeleton'
  | 'avatar-studio'
  | 'animation-editor'
  | 'analytics'
  | 'library'
  | 'export'
  | 'settings';

export type StudioMode = 'preview' | 'live';

export type ThemeMode = 'dark' | 'light';

export type CameraPreset = 'perspective' | 'front' | 'side' | 'rear';

export type PreviewSequenceId =
  | 'idle'
  | 'walking'
  | 'running'
  | 'dancing'
  | 'squatting'
  | 'martial-arts'
  | 'arm-gestures';

export type TrackingState =
  | 'idle'
  | 'starting'
  | 'tracked'
  | 'low_confidence'
  | 'no_person'
  | 'stale'
  | 'stopped'
  | 'error';

export type BackendStatus = 'disconnected' | 'checking' | 'connected' | 'error';

export interface StudioLayoutState {
  sidebarCollapsed: boolean;
  rightPanelOpen: boolean;
  timelineExpanded: boolean;
  fullscreenViewport: 'none' | 'camera' | 'avatar' | 'main';
}
