import * as THREE from 'three';
import type { CameraPreset } from '@/src/types/studio';

let cachedSoftwareGl: boolean | null = null;

export function detectSoftwareGl(): boolean {
  if (cachedSoftwareGl !== null) return cachedSoftwareGl;
  if (typeof document === 'undefined') {
    cachedSoftwareGl = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedSoftwareGl = false;
  }
  return cachedSoftwareGl;
}

export function getCameraPoseForPreset(preset: CameraPreset): {
  position: [number, number, number];
  target: [number, number, number];
} {
  switch (preset) {
    case 'front':
      return { position: [0, 1.05, 3.1], target: [0, 0.92, 0] };
    case 'side':
      return { position: [3.1, 1.05, 0.05], target: [0, 0.92, 0] };
    case 'rear':
      return { position: [0, 1.05, -3.1], target: [0, 0.92, 0] };
    case 'perspective':
    default:
      return { position: [2.15, 1.45, 2.55], target: [0, 0.9, 0] };
  }
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material?.dispose();
      }
    }
  });
}
