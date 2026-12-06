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

// Frame time cap for easing. A hitch (shader compile, texture upload, GC)
// otherwise hands damp() a huge delta and the animation skips ahead.
export const MAX_FRAME_DELTA = 1 / 30;

export function frameDelta(delta: number) {
  return Math.min(delta, MAX_FRAME_DELTA);
}
