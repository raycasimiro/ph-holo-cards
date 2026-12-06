import * as THREE from "three";

export function preparePhotoTextures(
  colorMap: THREE.Texture,
  maskMap: THREE.Texture,
  maxAnisotropy: number,
) {
  if (
    colorMap.flipY ||
    colorMap.colorSpace !== THREE.SRGBColorSpace ||
    colorMap.anisotropy !== maxAnisotropy
  ) {
    colorMap.flipY = false;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;
    colorMap.needsUpdate = true;
  }

  if (maskMap.flipY || maskMap.colorSpace !== THREE.NoColorSpace) {
    maskMap.flipY = false;
    maskMap.colorSpace = THREE.NoColorSpace;
    maskMap.needsUpdate = true;
  }
}

export function prepareFrameTextures(
  frameMap: THREE.Texture,
  maskMap: THREE.Texture,
  maxAnisotropy: number,
) {
  if (
    frameMap.colorSpace !== THREE.SRGBColorSpace ||
    frameMap.anisotropy !== maxAnisotropy
  ) {
    frameMap.colorSpace = THREE.SRGBColorSpace;
    frameMap.anisotropy = maxAnisotropy;
    frameMap.needsUpdate = true;
  }

  if (maskMap.colorSpace !== THREE.NoColorSpace) {
    maskMap.colorSpace = THREE.NoColorSpace;
    maskMap.needsUpdate = true;
  }
}
