import * as THREE from "three";

export const CARD_WIDTH = 2.5;
export const CARD_HEIGHT = 3.5;
export const CARD_RADIUS = 0.125;
export const CARD_MARGIN = 1.4;

export const CARD_DEFAULTS = {
  relief: 0.6,
  overscan: 0.98,
  holo: 1,
  frameHolo: 0.8,
  glareStrength: 0.34,
  glareSpread: 1.2,
  maxTilt: 18,
  settle: 0.18,
  foilBandPeriod: 0.125,
  foilBandContrast: 2.5,
};

export const NO_MASK =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mP4DwABAQEAHLCMmQAAAABJRU5ErkJggg==";

export function cardCameraDistance(fovDegrees: number, aspect: number) {
  const halfFov = THREE.MathUtils.degToRad(fovDegrees) / 2;

  return Math.max(
    (CARD_HEIGHT * CARD_MARGIN) / 2 / Math.tan(halfFov),
    (CARD_WIDTH * CARD_MARGIN) / 2 / (Math.tan(halfFov) * aspect),
  );
}

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function tileToWorld(
  camera: THREE.PerspectiveCamera,
  size: { width: number; height: number },
  box: TileRect,
) {
  const distance = cardCameraDistance(camera.fov, camera.aspect);
  const halfHeight =
    distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const halfWidth = halfHeight * camera.aspect;

  const ndcX = ((box.x + box.width / 2) / size.width) * 2 - 1;
  const ndcY = -(((box.y + box.height / 2) / size.height) * 2 - 1);

  return {
    x: ndcX * halfWidth,
    y: ndcY * halfHeight,
    scale: ((box.height / size.height) * 2 * halfHeight) / CARD_HEIGHT,
  };
}

export const MAX_FRAME_DELTA = 1 / 30;

export function frameDelta(delta: number) {
  return Math.min(delta, MAX_FRAME_DELTA);
}

// Devices without hover (phones, tablets) show each grid tile as one
// pre-composited image (photo + frame) and skip the hover shine layers.
// Hover devices keep the separate full-size photo and frame, with the
// photo's shine between them.
export const USE_CARD_PREVIEW =
  typeof window !== "undefined" && !window.matchMedia("(hover: hover)").matches;

export const CANVAS_DPR: [number, number] = [
  1,
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches
    ? 1.5
    : 2,
];
