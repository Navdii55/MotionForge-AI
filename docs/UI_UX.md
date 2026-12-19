# MotionForge AI — UI/UX Design Brief

## Direction
Premium creative tool, not a SaaS marketing dashboard. Graphite #181818, charcoal #292929, ivory #F5F4F0, orange #FF642E, lime #B9F568 for tracking status. No navy blue. Light theme uses ivory and neutral gray; ensure contrast, focus states and reduced-motion support. Use clean sans typography, compact controls, subtle borders, restrained motion. No project explanations, tech-stack cards, hero banners, fake statistics or redundant headings.

## Shell
Collapsible icon sidebar, compact top bar with mode selector (Live AI / Preview), connection state, theme and settings. Desktop-first responsive layout; panels stack on narrow screens. Tooltips for icons; keyboard navigation. Viewport maximization and resizable panels; persist layout preferences.

## Pages
| Page | Functional content |
|---|---|
| Workspace | New capture, recent recordings, resume session; no marketing |
| Live Capture | Camera and avatar split viewport, source selector, start/stop, record, calibration, confidence, FPS, overlay/mirror toggles |
| 3D Skeleton | Orbit/pan/zoom, grid, axes, joint selection, raw/filtered toggle, reset camera |
| Avatar Studio | Licensed bundled humanoid, import GLB, bone mapping, rest pose, viewport, calibration |
| Animation Editor | Play/pause, scrub, frame step, trim handles, loop, speed, save revision, keyframe tracks |
| Motion Analytics | Session selector, joint angle/velocity charts, confidence, measured performance; empty state if no data |
| Motion Library | Search, sort, rename, delete confirmation, open recording, preview thumbnails |
| Export Center | Format selector, options, validation, job status, download; unsupported formats disabled |
| Settings | Camera, resolution, model, smoothing, theme, storage and privacy |

## Interaction requirements
Use actual Three.js scene with a rigged or procedural articulated humanoid; orbit controls, lighting, shadows and skeleton overlay. Preview animation must move bones, not just rotate a static model. Timeline scrub updates pose; trim modifies playback range; controls have real state. Use subtle transitions and hover feedback; avoid gratuitous 3D decorations. Live controls disabled when backend unavailable. Explicit demo labels; never display invented live FPS or tracking confidence. Empty/loading/error states on every data-driven panel. Keyboard shortcuts: Space playback when editor focused, Escape exit fullscreen; avoid overriding text input. No camera permission request on page load.

## Acceptance
All navigation works, no overflow at 1280x720, no dead buttons, usable keyboard focus, no navy palette, no explanatory project copy. Preview runs without backend; Live shows real connection state. Asset licenses documented.
