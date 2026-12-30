import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CameraPreset } from '@/src/types/studio';
import { useSettingsStore } from '@/src/stores/useSettingsStore';
import { usePlaybackStore } from '@/src/stores/usePlaybackStore';
import { detectSoftwareGl, getCameraPoseForPreset } from '@/src/three/webglUtils';

interface StudioCanvasProps {
  children: React.ReactNode;
  cameraPreset?: CameraPreset;
  cameraResetNonce?: number;
  showFloorGrid?: boolean;
  showAxes?: boolean;
  lightIntensity?: number;
  drivePlayback?: boolean;
  liveSkeleton?: boolean;
  onDemand?: boolean;
  className?: string;
}

function StudioEnvironment({
  theme,
  lightIntensity,
  showFloorGrid,
  showAxes,
  isSoftwareGl,
  liveSkeleton,
}: {
  theme: 'dark' | 'light';
  lightIntensity: number;
  showFloorGrid: boolean;
  showAxes: boolean;
  isSoftwareGl: boolean;
  liveSkeleton: boolean;
}) {
  const { gl, scene } = useThree();

  useEffect(() => {
    if (liveSkeleton) return;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = new RoomEnvironment();
    const rt = pmrem.fromScene(env, 0.04);
    scene.environment = rt.texture;
    env.dispose();
    pmrem.dispose();
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [gl, scene, liveSkeleton]);

  const bgHex = theme === 'dark' ? '#181818' : '#E9E6DF';
  const floorHex = theme === 'dark' ? '#1D1D1F' : '#DFDCD4';
  const gridCell = theme === 'dark' ? '#2F2F33' : '#C9C5BC';
  const gridSection = theme === 'dark' ? '#47474D' : '#A8A398';

  return (
    <>
      <color attach="background" args={[bgHex]} />
      <fog attach="fog" args={[bgHex, 6.5, 16]} />

      {/* Balanced 3-point studio lighting + cool/warm hemisphere contrast */}
      <hemisphereLight
        args={[theme === 'dark' ? '#DCE6F5' : '#FFFFFF', theme === 'dark' ? '#262421' : '#8F8B82', 0.65 * lightIntensity]}
      />
      <directionalLight
        position={[3.2, 5.2, 3.6]}
        intensity={1.75 * lightIntensity}
        color="#FFF6EC"
        castShadow={!isSoftwareGl && !liveSkeleton}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={0.5}
        shadow-camera-far={16}
        shadow-camera-left={-2.5}
        shadow-camera-right={2.5}
        shadow-camera-top={2.8}
        shadow-camera-bottom={-2.5}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight
        position={[-3.5, 3.0, -3.2]}
        intensity={0.75 * lightIntensity}
        color="#CBD8F0"
      />
      <directionalLight position={[0, 2.2, -3.5]} intensity={0.55 * lightIntensity} color="#FF966E" />

      {/* Ground Plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
        <circleGeometry args={[9, 48]} />
        <meshStandardMaterial color={floorHex} roughness={0.88} metalness={0.08} />
      </mesh>

      {/* Studio Pedestal Reference Ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <ringGeometry args={[0.92, 0.945, 64]} />
        <meshBasicMaterial color="#FF642E" transparent opacity={0.38} />
      </mesh>

      {showFloorGrid && (
        <Grid
          position={[0, 0.002, 0]}
          args={[14, 14]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor={gridCell}
          sectionSize={2}
          sectionThickness={1.1}
          sectionColor={gridSection}
          fadeDistance={11}
          fadeStrength={1.5}
          infiniteGrid
        />
      )}

      {showAxes && <axesHelper args={[0.85]} />}
    </>
  );
}

function CameraController({
  preset,
  resetNonce,
  isSoftwareGl,
  drivePlayback,
}: {
  preset: CameraPreset;
  resetNonce: number;
  isSoftwareGl: boolean;
  drivePlayback: boolean;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, invalidate } = useThree();
  const animatingRef = useRef(false);
  const targetPosRef = useRef(new THREE.Vector3(2.15, 1.45, 2.55));
  const targetLookRef = useRef(new THREE.Vector3(0, 0.9, 0));

  useEffect(() => {
    const pose = getCameraPoseForPreset(preset);
    targetPosRef.current.set(...pose.position);
    targetLookRef.current.set(...pose.target);
    animatingRef.current = true;
    invalidate();
  }, [preset, resetNonce, invalidate]);

  useFrame((_state, delta) => {
    if (drivePlayback) {
      usePlaybackStore.getState().advancePlayback(Math.min(delta, 0.05));
    }

    if (animatingRef.current && controlsRef.current) {
      const alpha = 1 - Math.exp(-8 * Math.min(delta, 0.05));
      camera.position.lerp(targetPosRef.current, alpha);
      controlsRef.current.target.lerp(targetLookRef.current, alpha);
      controlsRef.current.update();

      if (
        camera.position.distanceTo(targetPosRef.current) < 0.015 &&
        controlsRef.current.target.distanceTo(targetLookRef.current) < 0.015
      ) {
        camera.position.copy(targetPosRef.current);
        controlsRef.current.target.copy(targetLookRef.current);
        controlsRef.current.update();
        animatingRef.current = false;
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!isSoftwareGl}
      dampingFactor={0.07}
      minDistance={1.1}
      maxDistance={9}
      maxPolarAngle={Math.PI / 2 - 0.02}
      target={[0, 0.9, 0]}
      onStart={() => {
        animatingRef.current = false;
      }}
    />
  );
}

export const StudioCanvas: React.FC<StudioCanvasProps> = ({
  children,
  cameraPreset = 'perspective',
  cameraResetNonce = 0,
  showFloorGrid = true,
  showAxes = false,
  lightIntensity = 1.0,
  drivePlayback = false,
  liveSkeleton = false,
  onDemand = false,
  className = '',
}) => {
  const theme = useSettingsStore((s) => s.theme);
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);
  const [contextLost, setContextLost] = useState(false);

  if (contextLost) {
    return (
      <div className={`flex h-full w-full flex-col items-center justify-center bg-[var(--mf-surface)] p-6 text-center ${className}`}>
        <p className="font-display text-sm font-semibold text-[var(--mf-text)]">WebGL Context Interrupted</p>
        <p className="mt-1 max-w-xs text-xs text-[var(--mf-text-muted)]">
          The 3D viewport lost its graphics context. Reload or switch viewports to restore rendering.
        </p>
      </div>
    );
  }

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <Canvas
        frameloop={liveSkeleton || onDemand ? 'demand' : 'always'}
        shadows={!isSoftwareGl && !liveSkeleton}
        dpr={isSoftwareGl ? 1 : [1, 2]}
        camera={{ position: [2.15, 1.45, 2.55], fov: 42, near: 0.05, far: 40 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
          dom.addEventListener('webglcontextrestored', () => {
            setContextLost(false);
          });
        }}
      >
        <StudioEnvironment
          theme={theme}
          lightIntensity={lightIntensity}
          showFloorGrid={showFloorGrid}
          showAxes={showAxes}
          isSoftwareGl={isSoftwareGl}
          liveSkeleton={liveSkeleton}
        />
        <CameraController
          preset={cameraPreset}
          resetNonce={cameraResetNonce}
          isSoftwareGl={isSoftwareGl}
          drivePlayback={drivePlayback}
        />
        {children}
      </Canvas>
    </div>
  );
};
