import type { BoneName } from '@/src/types/motion';

export interface LandmarkDef {
  id: number;
  name: string;
  region: 'head' | 'torso' | 'left_arm' | 'right_arm' | 'left_leg' | 'right_leg';
}

export const HAND_LANDMARK_NAMES = ['wrist', ...['thumb', 'index', 'middle', 'ring', 'little'].flatMap((finger) =>
  (finger === 'thumb' ? ['cmc', 'mcp', 'ip', 'tip'] : ['mcp', 'pip', 'dip', 'tip']).map((part) => `${finger}_${part}`),
)];

export const MEDIAPIPE_LANDMARKS: LandmarkDef[] = [
  { id: 0, name: 'nose', region: 'head' },
  { id: 1, name: 'left_eye_inner', region: 'head' },
  { id: 2, name: 'left_eye', region: 'head' },
  { id: 3, name: 'left_eye_outer', region: 'head' },
  { id: 4, name: 'right_eye_inner', region: 'head' },
  { id: 5, name: 'right_eye', region: 'head' },
  { id: 6, name: 'right_eye_outer', region: 'head' },
  { id: 7, name: 'left_ear', region: 'head' },
  { id: 8, name: 'right_ear', region: 'head' },
  { id: 9, name: 'mouth_left', region: 'head' },
  { id: 10, name: 'mouth_right', region: 'head' },
  { id: 11, name: 'left_shoulder', region: 'left_arm' },
  { id: 12, name: 'right_shoulder', region: 'right_arm' },
  { id: 13, name: 'left_elbow', region: 'left_arm' },
  { id: 14, name: 'right_elbow', region: 'right_arm' },
  { id: 15, name: 'left_wrist', region: 'left_arm' },
  { id: 16, name: 'right_wrist', region: 'right_arm' },
  { id: 17, name: 'left_pinky', region: 'left_arm' },
  { id: 18, name: 'right_pinky', region: 'right_arm' },
  { id: 19, name: 'left_index', region: 'left_arm' },
  { id: 20, name: 'right_index', region: 'right_arm' },
  { id: 21, name: 'left_thumb', region: 'left_arm' },
  { id: 22, name: 'right_thumb', region: 'right_arm' },
  { id: 23, name: 'left_hip', region: 'left_leg' },
  { id: 24, name: 'right_hip', region: 'right_leg' },
  { id: 25, name: 'left_knee', region: 'left_leg' },
  { id: 26, name: 'right_knee', region: 'right_leg' },
  { id: 27, name: 'left_ankle', region: 'left_leg' },
  { id: 28, name: 'right_ankle', region: 'right_leg' },
  { id: 29, name: 'left_heel', region: 'left_leg' },
  { id: 30, name: 'right_heel', region: 'right_leg' },
  { id: 31, name: 'left_foot_index', region: 'left_leg' },
  { id: 32, name: 'right_foot_index', region: 'right_leg' },
];

// Anatomically valid MediaPipe pose connections [fromId, toId]
export const SKELETON_CONNECTIONS: Array<[number, number]> = [
  // Face
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 7],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 8],
  [9, 10],
  // Torso
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  // Left Arm
  [11, 13],
  [13, 15],
  [15, 17],
  [15, 19],
  [15, 21],
  [17, 19],
  // Right Arm
  [12, 14],
  [14, 16],
  [16, 18],
  [16, 20],
  [16, 22],
  [18, 20],
  // Left Leg
  [23, 25],
  [25, 27],
  [27, 29],
  [27, 31],
  [29, 31],
  // Right Leg
  [24, 26],
  [26, 28],
  [28, 30],
  [28, 32],
  [30, 32],
];

export interface BoneHierarchyNode {
  name: BoneName;
  label: string;
  parent: BoneName | null;
  aliases: string[];
}

export const HUMANOID_BONE_HIERARCHY: BoneHierarchyNode[] = [
  { name: 'hips', label: 'Hips (Root)', parent: null, aliases: ['hips', 'pelvis', 'mixamorigHips', 'root'] },
  { name: 'spine', label: 'Spine', parent: 'hips', aliases: ['spine', 'spine_01', 'mixamorigSpine'] },
  { name: 'chest', label: 'Chest', parent: 'spine', aliases: ['chest', 'spine1', 'spine2', 'mixamorigSpine2'] },
  { name: 'neck', label: 'Neck', parent: 'chest', aliases: ['neck', 'mixamorigNeck'] },
  { name: 'head', label: 'Head', parent: 'neck', aliases: ['head', 'mixamorigHead'] },
  { name: 'left_shoulder', label: 'Left Clavicle', parent: 'chest', aliases: ['leftshoulder', 'clavicle_l', 'mixamorigLeftShoulder'] },
  { name: 'left_upper_arm', label: 'Left Upper Arm', parent: 'left_shoulder', aliases: ['leftarm', 'upperarm_l', 'mixamorigLeftArm'] },
  { name: 'left_forearm', label: 'Left Forearm', parent: 'left_upper_arm', aliases: ['leftforearm', 'lowerarm_l', 'mixamorigLeftForeArm'] },
  { name: 'left_hand', label: 'Left Hand', parent: 'left_forearm', aliases: ['lefthand', 'hand_l', 'mixamorigLeftHand'] },
  { name: 'right_shoulder', label: 'Right Clavicle', parent: 'chest', aliases: ['rightshoulder', 'clavicle_r', 'mixamorigRightShoulder'] },
  { name: 'right_upper_arm', label: 'Right Upper Arm', parent: 'right_shoulder', aliases: ['rightarm', 'upperarm_r', 'mixamorigRightArm'] },
  { name: 'right_forearm', label: 'Right Forearm', parent: 'right_upper_arm', aliases: ['rightforearm', 'lowerarm_r', 'mixamorigRightForeArm'] },
  { name: 'right_hand', label: 'Right Hand', parent: 'right_forearm', aliases: ['righthand', 'hand_r', 'mixamorigRightHand'] },
  { name: 'left_thigh', label: 'Left Thigh', parent: 'hips', aliases: ['leftupleg', 'thigh_l', 'mixamorigLeftUpLeg'] },
  { name: 'left_shin', label: 'Left Shin', parent: 'left_thigh', aliases: ['leftleg', 'calf_l', 'mixamorigLeftLeg'] },
  { name: 'left_foot', label: 'Left Foot', parent: 'left_shin', aliases: ['leftfoot', 'foot_l', 'mixamorigLeftFoot'] },
  { name: 'left_toe', label: 'Left Toe', parent: 'left_foot', aliases: ['lefttoebase', 'ball_l', 'mixamorigLeftToeBase'] },
  { name: 'right_thigh', label: 'Right Thigh', parent: 'hips', aliases: ['rightupleg', 'thigh_r', 'mixamorigRightUpLeg'] },
  { name: 'right_shin', label: 'Right Shin', parent: 'right_thigh', aliases: ['rightleg', 'calf_r', 'mixamorigRightLeg'] },
  { name: 'right_foot', label: 'Right Foot', parent: 'right_shin', aliases: ['rightfoot', 'foot_r', 'mixamorigRightFoot'] },
  { name: 'right_toe', label: 'Right Toe', parent: 'right_foot', aliases: ['righttoebase', 'ball_r', 'mixamorigRightToeBase'] },
];
