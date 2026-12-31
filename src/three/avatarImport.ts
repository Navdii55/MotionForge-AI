import { Box3, Group, LoadingManager, Mesh, Quaternion, SkinnedMesh, Texture, Vector3 } from 'three';
import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AVATAR_BODY_MAP, inspectAvatarRig, REQUIRED_BODY_ROLES } from './avatarRig.ts';
import type { AvatarAssignments } from './avatarRig.ts';
import { BodyRetargeter } from './bodyRetarget.ts';

const MiB = 1024 * 1024;
export const MAX_AVATAR_BYTES = 32 * MiB;
const SAFE_EXTENSIONS = new Set([
  'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit', 'KHR_materials_clearcoat',
  'KHR_materials_ior', 'KHR_materials_iridescence', 'KHR_materials_sheen', 'KHR_materials_specular',
  'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_emissive_strength',
  'KHR_materials_anisotropy', 'KHR_materials_dispersion',
]);

interface Document {
  asset?: { version?: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  nodes?: { children?: number[] }[];
  buffers?: { byteLength: number; uri?: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[];
  accessors?: { count: number; type: string }[];
  meshes?: { primitives: unknown[] }[];
  images?: { uri?: string; bufferView?: number; mimeType?: string }[];
  textures?: { source: number }[];
  skins?: unknown[];
  animations?: unknown[];
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function dataUri(uri: string, mime: RegExp) {
  const match = /^data:([a-z0-9./+-]+);base64,([a-z0-9+/]*={0,2})$/i.exec(uri);
  check(match && mime.test(match[1]), 'Use embedded base64 assets. External, relative and blob URLs are unsupported.');
  return { bytes: Uint8Array.from(atob(match[2]), (byte) => byte.charCodeAt(0)), mime: match[1].toLowerCase() };
}

function imageDimensions(bytes: Uint8Array, mime: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (mime === 'image/png' && bytes.length >= 33 && view.getBigUint64(0) === 0x89504e470d0a1a0an &&
    view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (mime === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let offset = 2; offset + 8 < bytes.length;) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (offset + 7 > bytes.length || marker === 0xda) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      offset += length;
    }
  }
  throw new Error('Textures must be valid embedded PNG or JPEG images.');
}

function avatarDocument(file: ArrayBuffer, extension: string) {
  check(file.byteLength <= MAX_AVATAR_BYTES, 'Avatar files are limited to 32 MiB.');
  const header = new DataView(file);
  let json = new Uint8Array(file);
  let binary: Uint8Array | undefined;
  if (extension === 'glb') {
    check(file.byteLength >= 20 && header.getUint32(0, true) === 0x46546c67 && header.getUint32(4, true) === 2
      && header.getUint32(8, true) === file.byteLength, 'Invalid GLB 2.0 header.');
    const end = 20 + header.getUint32(12, true);
    check(end <= file.byteLength && header.getUint32(16, true) === 0x4e4f534a && end % 4 === 0, 'Invalid GLB JSON chunk.');
    json = new Uint8Array(file, 20, end - 20);
    if (end < file.byteLength) {
      check(end + 8 <= file.byteLength && header.getUint32(end + 4, true) === 0x004e4942
        && end + 8 + header.getUint32(end, true) === file.byteLength, 'Invalid GLB binary chunk.');
      binary = new Uint8Array(file, end + 8);
    }
  }
  let document: Document;
  try {
    document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)) as Document;
  } catch {
    throw new Error('The avatar contains malformed glTF JSON.');
  }
  check(document?.asset?.version === '2.0', 'Select a glTF 2.0 avatar.');
  for (const extension of [...(document.extensionsUsed ?? []), ...(document.extensionsRequired ?? [])]) {
    check(SAFE_EXTENSIONS.has(extension), `Unsupported avatar extension: ${extension}.`);
  }
  // Only image and buffer readers consume URLs, and those readers use validated bytes below.
  const nodes = document.nodes ?? [];
  check(nodes.length <= 512 && (document.skins?.length ?? 0) > 0, 'Use a weighted humanoid rig with at most 512 nodes.');
  const incoming = new Set<number>();
  const stack = new Set<number>();
  const checked = new Set<number>();
  const visit = (index: number, depth: number) => {
    check(depth <= 128 && !stack.has(index), 'Invalid or excessively deep node hierarchy.');
    if (checked.has(index)) return;
    stack.add(index);
    for (const child of nodes[index].children ?? []) {
      check(Number.isInteger(child) && nodes[child] && !incoming.has(child), 'Invalid or shared child in the node hierarchy.');
      incoming.add(child);
      visit(child, depth + 1);
    }
    stack.delete(index);
    checked.add(index);
  };
  nodes.forEach((_, index) => visit(index, 0));
  let entries = 0;
  const components = new Map([['SCALAR', 1], ['VEC2', 2], ['VEC3', 3], ['VEC4', 4],
    ['MAT2', 4], ['MAT3', 9], ['MAT4', 16]]);
  for (const { count, type } of document.accessors ?? []) {
    const width = components.get(type);
    check(Number.isInteger(count) && count > 0 && width, 'Invalid geometry accessor.');
    entries += count * width;
  }
  check(entries <= 8_000_000 && (document.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.length, 0) <= 128,
    'Avatar geometry exceeds the accessor or primitive budget.');
  const buffers = (document.buffers ?? []).map(({ uri, byteLength }, index) => {
    const bytes = uri === undefined && index === 0 ? binary
      : dataUri(uri ?? '', /^(application\/octet-stream|application\/gltf-buffer)$/i).bytes;
    check(bytes && Number.isInteger(byteLength) && byteLength > 0 && bytes.length >= byteLength
      && bytes.length - byteLength <= (uri === undefined ? 3 : 0), 'Invalid or missing avatar buffer.');
    return bytes.slice(0, byteLength);
  });
  const views = (document.bufferViews ?? []).map(({ buffer, byteOffset = 0, byteLength }) => {
    const bytes = buffers[buffer];
    check(bytes && Number.isInteger(byteOffset) && Number.isInteger(byteLength)
      && byteOffset >= 0 && byteLength > 0 && byteOffset + byteLength <= bytes.length, 'Invalid buffer view.');
    return bytes.subarray(byteOffset, byteOffset + byteLength);
  });
  let pixels = 0;
  const textures = document.textures ?? [];
  check(textures.length <= 32 && (document.images?.length ?? 0) <= 16, 'Use at most 16 images and 32 textures.');
  check(textures.every(({ source }) => Number.isInteger(source) && !!document.images?.[source]), 'Invalid texture source.');
  const images = (document.images ?? []).map(({ uri, mimeType, bufferView }) => {
    const data = uri !== undefined ? dataUri(uri, /^image\/(png|jpeg)$/i)
      : { bytes: views[bufferView ?? -1], mime: mimeType ?? '' };
    check(data.bytes && !(uri !== undefined && bufferView !== undefined), 'Missing or ambiguous embedded image.');
    const [width, height] = imageDimensions(data.bytes, data.mime);
    pixels += width * height;
    check(width > 0 && height > 0 && width <= 2048 && height <= 2048 && pixels <= 16 * 1024 * 1024,
      'Textures are limited to 2048 × 2048 pixels each and 16 megapixels total.');
    return { ...data, width, height };
  });
  delete document.animations;
  for (const buffer of document.buffers ?? []) delete buffer.uri;
  document.images?.forEach((image, index) => { image.uri = `embedded-image-${index}`; });
  return { document, buffers, images };
}

function validateGeometry(scene: Object3D) {
  let vertices = 0;
  let skins = 0;
  const jointsFound = new Set<Object3D>();
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) {
      check(!('isLine' in node) && !('isPoints' in node), 'Use triangle meshes for avatar geometry.');
      return;
    }
    const positions = node.geometry.getAttribute('position');
    const index = node.geometry.getIndex();
    check(positions && positions.itemSize === 3 && positions.count >= 3 && (index?.count ?? positions.count) % 3 === 0, 'Invalid triangle geometry.');
    vertices += positions.count;
    check(vertices <= 250_000, 'The avatar geometry exceeds 250,000 vertices.');
    for (let i = 0; i < positions.count; i++) {
      check(Number.isFinite(positions.getX(i)) && Number.isFinite(positions.getY(i)) && Number.isFinite(positions.getZ(i)), 'Geometry contains an invalid vertex.');
    }
    if (index) for (let i = 0; i < index.count; i++) check(index.getX(i) < positions.count, 'Invalid triangle index.');
    if (!(node instanceof SkinnedMesh)) return;
    const weights = node.geometry.getAttribute('skinWeight');
    const joints = node.geometry.getAttribute('skinIndex');
    const bones = node.skeleton.bones;
    check(bones.length > 0 && bones.length <= 256 && weights?.itemSize === 4 && joints?.itemSize === 4 &&
      weights.count === positions.count && joints.count === positions.count, 'Invalid skin or skin-weight attributes.');
    for (let i = 0; i < weights.count; i++) {
      let total = 0;
      for (let j = 0; j < 4; j++) {
        const weight = weights.getComponent(i, j);
        const joint = joints.getComponent(i, j);
        check(Number.isFinite(weight) && weight >= 0 && Number.isInteger(joint) && joint >= 0
          && joint < bones.length, 'Invalid skin influence.');
        total += weight;
      }
      check(total > 0 && Math.abs(total - 1) < .03, 'Skin weights must be normalized.');
    }
    bones.forEach((bone) => jointsFound.add(bone));
    skins++;
  });
  check(skins, 'The avatar has no weighted skin.');
  check(jointsFound.size >= REQUIRED_BODY_ROLES.length, 'The skin has too few joints for a humanoid avatar.');
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) return;
    for (const bone of node.skeleton.bones) {
      const scale = bone.getWorldScale(new Vector3());
      check(scale.toArray().every((n) => Number.isFinite(n) && n > 0)
        && Math.max(scale.x, scale.y, scale.z) / Math.min(scale.x, scale.y, scale.z) < 1.015,
        'Remove mirrored or nonuniform armature scales before exporting.');
    }
  });
}

export interface AvatarAsset { scene: Object3D; dispose(): void }

export async function loadAvatar(file: ArrayBuffer, name: string): Promise<AvatarAsset> {
  const extension = name.split('.').pop()?.toLowerCase();
  check(extension === 'glb' || extension === 'gltf', 'Choose a .glb or self-contained .gltf file.');
  const { document, buffers, images } = avatarDocument(file, extension);
  const resources = new Set<{ dispose(): void }>();
  const bitmaps: ImageBitmap[] = [];
  const dispose = () => {
    for (const resource of resources) resource.dispose();
    for (const image of bitmaps) image.close();
    resources.clear();
    bitmaps.length = 0;
  };
  try {
    for (const { bytes, mime, width, height } of images) {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mime }), {
        colorSpaceConversion: 'none', premultiplyAlpha: 'none',
      });
      bitmaps.push(image);
      check(image.width === width && image.height === height, 'Texture dimensions do not match its header.');
    }
    const manager = new LoadingManager().setURLModifier(() => { throw new Error('Avatar resource requests are disabled.'); });
    const result = await new GLTFLoader(manager).register((parser) => {
      parser.loadBuffer = async (index) => new Uint8Array(buffers[index]).buffer;
      parser.loadImageSource = async (index) => {
        const texture = new Texture(bitmaps[index]);
        texture.needsUpdate = true;
        resources.add(texture);
        return texture;
      };
      return { name: 'localAvatar' };
    }).parseAsync(JSON.stringify(document), '');
    for (const scene of result.scenes) scene.traverse((node) => {
      if (node instanceof SkinnedMesh) resources.add(node.skeleton);
      if (!(node instanceof Mesh)) return;
      resources.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        resources.add(material);
        for (const value of Object.values(material)) if (value instanceof Texture) resources.add(value);
      }
    });
    validateGeometry(result.scene);
    return { scene: result.scene, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function prepareAvatar(asset: AvatarAsset, custom: boolean, assignments: AvatarAssignments = {}) {
  const scene = new Group();
  scene.add(asset.scene);
  const rig = inspectAvatarRig(scene, AVATAR_BODY_MAP, assignments);
  if (custom && rig.reference) {
    scene.quaternion.copy(new Quaternion(...rig.reference.canonicalToRig).invert());
  }
  const bounds = new Box3().setFromObject(scene, true);
  const size = bounds.getSize(new Vector3());
  check(size.toArray().every(Number.isFinite) && size.y > 1e-5, 'The avatar has invalid bounds.');
  const center = bounds.getCenter(new Vector3());
  const scale = 1.8 / Math.max(size.y, size.x * .75, size.z);
  // Keep render-space and solver-space lengths in the same units for tiny and large source rigs.
  scene.scale.setScalar(scale);
  const normalized = inspectAvatarRig(scene, AVATAR_BODY_MAP, assignments);
  return { scene, rig: normalized, driver: normalized.capabilities.body ? new BodyRetargeter(scene, normalized) : null, scale: 1,
    offset: new Vector3(-center.x * scale, -bounds.min.y * scale, -center.z * scale).toArray() };
}
