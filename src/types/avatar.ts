import type { BoneName } from './motion';

export type AvatarStyleId = 'vanguard-mk4' | 'kinetic-exo' | 'anatomical-clay' | 'custom-glb';

export type RestPoseMode = 'a-pose' | 't-pose';

export interface AvatarPreset {
  id: AvatarStyleId;
  name: string;
  rig_type: 'humanoid_21' | 'custom_gltf';
  license: string;
  description: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  jointColor: string;
  metalness: number;
  roughness: number;
}

export interface CustomGlbAsset {
  id: string;
  name: string;
  objectUrl: string;
  bonesFound: string[];
  hasSkinnedMesh: boolean;
  isCompatibleRig: boolean;
  compatibilityNote: string;
  mappedBones: Partial<Record<BoneName, string>>;
}
