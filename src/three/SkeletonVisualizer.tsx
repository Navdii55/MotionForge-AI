import React, { useMemo } from 'react';
import { Html, Line } from '@react-three/drei';
import type { PoseLandmark } from '@/src/types/motion';
import { SKELETON_CONNECTIONS } from '@/src/data/skeletonTopology';

interface SkeletonVisualizerProps {
  landmarks: PoseLandmark[];
  selectedJointId?: number | null;
  onSelectJoint?: (id: number) => void;
  showBones?: boolean;
  showJoints?: boolean;
  showLabels?: boolean;
  confidenceThreshold?: number;
  opacity?: number;
}

export const SkeletonVisualizer: React.FC<SkeletonVisualizerProps> = ({
  landmarks,
  selectedJointId = null,
  onSelectJoint,
  showBones = true,
  showJoints = true,
  showLabels = false,
  confidenceThreshold = 0.5,
  opacity = 1,
}) => {
  const landmarkMap = useMemo(() => {
    const map = new Map<number, PoseLandmark>();
    for (const lm of landmarks) {
      map.set(lm.id, lm);
    }
    return map;
  }, [landmarks]);

  const boneSegments = useMemo(() => {
    if (!showBones) return [];
    const segs: Array<{
      key: string;
      points: [[number, number, number], [number, number, number]];
      color: string;
    }> = [];

    for (const [aId, bId] of SKELETON_CONNECTIONS) {
      const a = landmarkMap.get(aId);
      const b = landmarkMap.get(bId);
      if (!a?.valid || !b?.valid || !a.world || !b.world) continue;
      const minConf = Math.min(a.confidence, b.confidence);
      const isLow = minConf < confidenceThreshold;
      segs.push({
        key: `${aId}-${bId}`,
        points: [a.world, b.world],
        color: isLow ? '#F59E0B' : '#B9F568',
      });
    }
    return segs;
  }, [landmarkMap, showBones, confidenceThreshold]);

  return (
    <group>
      {/* Anatomical bone connections */}
      {boneSegments.map((seg) => (
        <Line
          key={seg.key}
          points={seg.points}
          color={seg.color}
          lineWidth={2.5}
          transparent
          opacity={opacity * 0.9}
        />
      ))}

      {/* 33 Landmark Joint Spheres */}
      {showJoints &&
        landmarks.map((lm) => {
          if (!lm.valid || !lm.world) return null;
          const isSelected = lm.id === selectedJointId;
          const isLow = lm.confidence < confidenceThreshold;
          const isFace = lm.id <= 10;
          const radius = isSelected ? 0.036 : isFace ? 0.015 : 0.024;
          const color = isSelected ? '#FF642E' : isLow ? '#F59E0B' : '#B9F568';

          return (
            <group key={lm.id} position={lm.world}>
              <mesh
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectJoint?.(lm.id);
                }}
              >
                <sphereGeometry args={[radius, 14, 14]} />
                <meshStandardMaterial
                  color={color}
                  emissive={isSelected ? '#FF642E' : '#000000'}
                  emissiveIntensity={isSelected ? 0.5 : 0}
                  roughness={0.35}
                  metalness={0.2}
                  transparent={opacity < 1}
                  opacity={opacity}
                />
              </mesh>

              {isSelected && (
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.048, 0.06, 24]} />
                  <meshBasicMaterial color="#FF642E" side={2} />
                </mesh>
              )}

              {showLabels && (!isFace || isSelected || lm.id === 0) && (
                <Html
                  position={[0.04, 0.03, 0]}
                  center={false}
                  style={{ pointerEvents: 'none' }}
                >
                  <span className="whitespace-nowrap rounded bg-[#181818]/85 px-1.5 py-0.5 font-mono text-[10px] text-[#F5F4F0] border border-[#444]">
                    {lm.id}: {lm.name}
                  </span>
                </Html>
              )}
            </group>
          );
        })}
    </group>
  );
};
