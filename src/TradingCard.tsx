import { MeshPortalMaterial } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import * as easing from "maath/easing";
import { RoundedPlaneGeometry } from "maath/geometry";
import type { RefObject } from "react";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  CARD_DEFAULTS,
  CARD_HEIGHT,
  CARD_RADIUS,
  CARD_WIDTH,
  NO_MASK,
  cardCameraDistance,
} from "./cardMetrics";

const PLANE_CLEARANCE = 0.005;
const FRAME_CLEARANCE = 0.002;

interface CardPointer {
  pointer: THREE.Vector2;
  hover: number;
  camera: THREE.Vector3;
}

interface PhotoLayerProps {
  open: boolean;
  settle: number;
  src: string;
  texture: string;
  mask?: string;
  relief: number;
  overscan: number;
  holo: number;
  glareStrength: number;
  glareSpread: number;
  cardPointer: CardPointer;
}

interface CardFrameProps {
  open: boolean;
  settle: number;
  frame: string;
  frameMask?: string;
  holo: number;
  glareStrength: number;
  glareSpread: number;
  cardPointer: CardPointer;
}

interface TradingCardProps {
  src?: string;
  texture?: string;
  mask?: string;
  frame?: string;
  frameMask?: string;
  relief?: number;
  overscan?: number;
  holo?: number;
  frameHolo?: number;
  glareStrength?: number;
  glareSpread?: number;
  maxTilt?: number;
  className?: string;
}

type CardProps = Required<
  Omit<TradingCardProps, "className" | "mask" | "frameMask">
> &
  Pick<TradingCardProps, "mask" | "frameMask"> & {
    open?: boolean;
    settle?: number;
    tiltTargetRef?: RefObject<HTMLElement | null>;
  };

interface FrameUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uFrame: THREE.IUniform<THREE.Texture>;
  uMask: THREE.IUniform<THREE.Texture>;
  uPointer: THREE.IUniform<THREE.Vector2>;
  uHover: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uGlareStrength: THREE.IUniform<number>;
  uGlareSpread: THREE.IUniform<number>;
}

interface FoilUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uPhoto: THREE.IUniform<THREE.Texture>;
  uMask: THREE.IUniform<THREE.Texture>;
  uMaskFit: THREE.IUniform<THREE.Vector2>;
  uPointer: THREE.IUniform<THREE.Vector2>;
  uHover: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
  uGlareStrength: THREE.IUniform<number>;
  uGlareSpread: THREE.IUniform<number>;
  uCardFromPhoto: THREE.IUniform<THREE.Matrix4>;
  uCardCamera: THREE.IUniform<THREE.Vector3>;
  uCardHalf: THREE.IUniform<THREE.Vector2>;
}

function textureSize(texture: THREE.Texture) {
  return texture.image as { width: number; height: number };
}

const FOIL_CHUNK = /* glsl */ `
  // Every size and position in the reference is a percentage of the card box, so
  // this works in a space where the card is one unit tall, centred on the origin,
  // y up. Interpolated from the shared metrics so it cannot drift from them.
  const float CARD_W = ${(CARD_WIDTH / CARD_HEIGHT).toFixed(8)};
  const float CARD_H = 1.0;

  // --angle: 133deg. CSS measures a gradient's angle from straight up, clockwise,
  // so the direction it actually runs in is (sin, cos) of that.
  const vec2 FOIL_ANGLE = vec2(0.73135370, -0.68199836);

  vec3 blendHardLight(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend,
      1.0 - 2.0 * (1.0 - base) * (1.0 - blend),
      step(0.5, blend)
    );
  }

  vec3 blendSoftLight(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend + base * base * (1.0 - 2.0 * blend),
      sqrt(max(base, 0.0)) * (2.0 * blend - 1.0) + 2.0 * base * (1.0 - blend),
      step(0.5, blend)
    );
  }

  // Cb / (1 - Cs). A base of zero stays zero, which is what lets the foil's dark
  // stretches leave the artwork completely untouched.
  vec3 blendColorDodge(vec3 base, vec3 blend) {
    return clamp(base / max(1.0 - blend, 1e-4), 0.0, 1.0);
  }

  // The compositing spec's Lum(), which is not the same weighting as luma below
  float cssLum(vec3 color) {
    return dot(color, vec3(0.3, 0.59, 0.11));
  }

  // Pulls an out-of-gamut colour back in around its own luminosity, so the
  // non-separable blends cannot blow a channel out on their own.
  vec3 clipColor(vec3 color) {
    float lum = cssLum(color);
    float low = min(min(color.r, color.g), color.b);
    float high = max(max(color.r, color.g), color.b);

    if (low < 0.0) {
      color = lum + (color - lum) * lum / max(lum - low, 1e-6);
    }

    if (high > 1.0) {
      color = lum + (color - lum) * (1.0 - lum) / max(high - lum, 1e-6);
    }

    return color;
  }

  /**
   * background-blend-mode: hue. Non-separable: it keeps the backdrop's saturation
   * and luminosity and takes only the hue of what is blended over it. This is the
   * load-bearing blend of the whole effect — the bands underneath decide how
   * bright the foil is, and this decides only what colour that brightness is.
   */
  vec3 blendHue(vec3 base, vec3 blend) {
    float low = min(min(blend.r, blend.g), blend.b);
    float high = max(max(blend.r, blend.g), blend.b);
    float baseSat =
      max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);

    // SetSat: rescale to the backdrop's saturation, keeping the channel ordering
    vec3 hue = high > low ? (blend - low) * baseSat / (high - low) : vec3(0.0);

    // SetLum
    return clipColor(hue + (cssLum(base) - cssLum(hue)));
  }

  vec3 saturate3(vec3 color, float amount) {
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

    return mix(vec3(luma), color, amount);
  }

  /**
   * filter: brightness() contrast() saturate(), applied left to right the way CSS
   * does. Clamped on the way out because this is the point where a browser would
   * have rasterised the layer to 8-bit — and the clipping is not incidental, it is
   * what crushes everything but the band crests to black.
   */
  vec3 cssFilter(vec3 color, float brightness, float contrast, float saturation) {
    color *= brightness;
    color = (color - 0.5) * contrast + 0.5;

    return clamp(saturate3(color, saturation), 0.0, 1.0);
  }

  /**
   * How far along the repeating 133deg gradient a point falls, in periods.
   *
   * sizeX is the layer's background-size width in card widths and posX its
   * background-position-x. Between them they set both how fine the bands are —
   * a wider image stretches the gradient line, so one period covers more of the
   * card — and how far the pointer slides them.
   */
  float diagonalPhase(vec2 p, float sizeX, float posX) {
    float imageW = CARD_W * sizeX;

    // background-position resolves to (container - image) * percentage, which is
    // negative here because every one of these layers is wider than the card
    float left = CARD_W * -0.5 + (CARD_W - imageW) * posX;
    vec2 centre = vec2(left + imageW * 0.5, 0.0);

    // CSS measures a gradient's stops along a line through the centre of the
    // image, long enough that the perpendiculars at its ends touch the corners
    float span = abs(imageW * FOIL_ANGLE.x) + abs(CARD_H * FOIL_ANGLE.y);

    // A repeating gradient tiles from its first stop to its last, so the
    // reference's period is 12% even though its visible band ends at 10%.
    // Tightened here for a few more bands across the card — the profile below is
    // written in fractions of a period, so it scales along with this rather than
    // needing its own adjustment.
    return (dot(p - centre, FOIL_ANGLE) + span * 0.5) / (0.12 * span);
  }

  /**
   * One period of that gradient: navy for most of it, ramping to a pale cyan
   * plateau with a brighter crest at its middle. Broad rather than a hairline —
   * the contrast pass downstream is what narrows it into a band.
   */
  vec3 diagonalColor(float phase) {
    // #0e152e, hsl(180, 10%, 60%) and hsl(180, 29%, 66%)
    const vec3 NAVY = vec3(0.05490, 0.08235, 0.18039);
    const vec3 EDGE = vec3(0.56000, 0.64000, 0.64000);
    const vec3 CREST = vec3(0.56140, 0.75860, 0.75860);

    // The reference's stops — 0, 3.8, 4.5, 5.2 and 10% of its 12% period — as
    // fractions of a period, so they hold at whatever period is set above
    float f = fract(phase);
    vec3 band = mix(NAVY, EDGE, clamp(f / 0.3166667, 0.0, 1.0));

    band = mix(band, CREST, clamp(1.0 - abs(f - 0.375) / 0.0583333, 0.0, 1.0));

    return mix(band, NAVY, clamp((f - 0.4333333) / 0.4, 0.0, 1.0));
  }

  /**
   * How far along the vertical sunpillar gradient a point falls, in periods.
   *
   * sizeY is enormous in the reference — 700% of the card for one layer, 400% for
   * the other — which is what stretches a six-stop rainbow out to roughly half a
   * cycle across the card. Cram more cycles in and the foil stops reading as metal
   * catching light and starts reading as a printed rainbow.
   */
  float rainbowPhase(float y, float sizeY, float posY) {
    float imageH = CARD_H * sizeY;

    // 0deg runs up the image, so measure from its bottom edge
    float fromBottom = y - CARD_H * 0.5 - (imageH - CARD_H) * posY + imageH;

    // The stops span 5%..35% of the image, so a period is 30% of it
    return (fromBottom - 0.05 * imageH) / (0.3 * imageH);
  }

  // A circular tent, so only the two stops either side of an index contribute and
  // their weights sum to one. Cheaper than branching, and wraps for free.
  float sunpillarWeight(float index, float stop) {
    float gap = abs(index - stop);

    return max(0.0, 1.0 - min(gap, 6.0 - gap));
  }

  /** --sunpillar-1..6, interpolated. Only the hue survives the blend. */
  vec3 sunpillar(float index) {
    const vec3 S1 = vec3(1.00000, 0.47800, 0.46000);
    const vec3 S2 = vec3(1.00000, 0.92770, 0.38000);
    const vec3 S3 = vec3(0.65900, 1.00000, 0.38000);
    const vec3 S4 = vec3(0.52000, 1.00000, 0.96800);
    const vec3 S5 = vec3(0.48000, 0.58400, 1.00000);
    const vec3 S6 = vec3(0.84700, 0.46000, 1.00000);

    float i = mod(index, 6.0);

    return S1 * sunpillarWeight(i, 0.0) +
      S2 * sunpillarWeight(i, 1.0) +
      S3 * sunpillarWeight(i, 2.0) +
      S4 * sunpillarWeight(i, 3.0) +
      S5 * sunpillarWeight(i, 4.0) +
      S6 * sunpillarWeight(i, 5.0);
  }

  /**
   * The bottom gradient of the stack: black at 10% alpha near the pointer out to
   * 25% at the far corner. Only its alpha varies, so that is all this returns.
   */
  float shadeAlpha(vec2 p, vec2 pointer, vec2 background) {
    // background-size: 200% 100%
    float imageW = CARD_W * 2.0;
    float left = CARD_W * -0.5 + (CARD_W - imageW) * background.x;

    vec2 centre = vec2(
      left + imageW * pointer.x,
      CARD_H * (0.5 - pointer.y)
    );

    // farthest-corner: the radius reaches whichever corner of the image is furthest
    vec2 corner = max(
      abs(centre - vec2(left, CARD_H * -0.5)),
      abs(centre - vec2(left + imageW, CARD_H * 0.5))
    );

    float n = length(p - centre) / max(length(corner), 1e-4);
    float alpha = mix(0.1, 0.15, clamp((n - 0.12) / 0.08, 0.0, 1.0));

    return mix(alpha, 0.25, clamp((n - 0.2) / 1.0, 0.0, 1.0));
  }

  /**
   * One .card__shine's worth of gradients: the shade, hard-lit by the 133deg
   * bands, hue-blended with the rainbow. The reference has a grain texture
   * screened over the top of this, which is omitted — it needs an asset, and it
   * only adds tooth.
   */
  vec3 foilStack(
    vec2 p,
    float bandSize,
    float bandPos,
    float rainbowSize,
    float rainbowPos,
    float palette,
    float shade
  ) {
    vec3 bands = diagonalColor(diagonalPhase(p, bandSize, bandPos));

    // Blending onto a backdrop that is only 10-25% opaque, so most of the bands
    // survive and the shade just deepens them away from the pointer
    vec3 lit = mix(bands, blendHardLight(vec3(0.0), bands), shade);

    float hue = fract(rainbowPhase(p.y, rainbowSize, rainbowPos)) * 6.0;

    return blendHue(lit, sunpillar(hue + palette));
  }

  /** The whole foil, before it meets the artwork. */
  vec3 foilColor(vec2 p, vec2 pointer, vec2 background) {
    float shade = shadeAlpha(p, pointer, background);

    // .card__shine: 300%-wide bands, a 700%-tall rainbow, sliding one way
    vec3 shine = foilStack(p, 3.0, background.x, 7.0, background.y, 0.0, shade);

    // .card__shine:after: finer bands over a shorter rainbow on a palette rotated
    // by one stop, with its horizontal position mirrored so it slides the other
    // way. The crossing of these two is the effect.
    vec3 crossing =
      foilStack(p, 1.95, -background.x, 4.0, background.y, 5.0, shade);

    crossing = cssFilter(crossing, 1.0, 2.5, 1.75);

    // The reference finishes on contrast(2.95), which crushes everything but the
    // band crests to black. Eased off so the cut lands lower on each ramp and
    // more of it survives, which is what widens the bands.
    return cssFilter(blendSoftLight(shine, crossing), 0.8, 2.2, 0.65);
  }

  /**
   * .card__glare: a farthest-corner radial from the pointer, white at its centre
   * and black past the far corner. Returns straight alpha alongside the colour;
   * CSS interpolates gradient stops premultiplied, so the stops carry theirs in.
   *
   * The spread scales the radius the stops are measured against, which is the
   * one knob that moves the whole falloff at once.
   */
  vec4 glareColor(vec2 p, vec2 pointer, float spread) {
    vec2 centre = vec2(
      CARD_W * (pointer.x - 0.5),
      CARD_H * (0.5 - pointer.y)
    );
    vec2 corner = max(
      abs(centre - vec2(CARD_W, CARD_H) * -0.5),
      abs(centre - vec2(CARD_W, CARD_H) * 0.5)
    );

    float n = length(p - centre) / max(length(corner) * spread, 1e-4);

    // white, then hsl(210, 3%, 54%) at 33% alpha, then near-black at 90%
    const vec4 NEAR = vec4(1.0, 1.0, 1.0, 1.0);
    const vec4 MID = vec4(0.173646, 0.178200, 0.182754, 0.33);
    const vec4 FAR = vec4(0.18, 0.18, 0.18, 0.9);

    // smoothstep where the reference ramps linearly. A linear ramp out of the
    // hotspot has no shoulder, so it reads as a cone of light laid over the art;
    // easing both ends is what makes it read as a curved surface catching it.
    vec4 glare = mix(NEAR, MID, smoothstep(0.0, 0.45, n));

    glare = mix(glare, FAR, smoothstep(0.45, 1.3, n));

    return vec4(
      cssFilter(glare.rgb / max(glare.a, 1e-4), 0.9, 1.75, 1.0),
      glare.a
    );
  }

  /**
   * Composites the foil over a gamma-encoded base. CSS blend modes operate on
   * gamma-encoded values, so callers must encode before calling and decode after,
   * or colour-dodge lands nowhere near the reference.
   *
   * The shine amount is the foil's own opacity and is masked; the glare amount is
   * the sheen sitting on the surface, which the reference does not mask, because
   * the whole card catches the light whether or not that part of it is foiled.
   */
  vec3 applyFoil(
    vec3 base,
    vec2 fp,
    vec2 pointer,
    float shine,
    float glare,
    float spread
  ) {
    // The card box in the units the percentages above assume
    vec2 p = vec2(fp.x * CARD_W, fp.y * CARD_H) * 0.5;

    // --pointer-x / --pointer-y, 0..1 and y down, the way CSS reports them
    vec2 pointer01 = vec2(pointer.x, -pointer.y) * 0.5 + 0.5;

    // --background-x / --background-y. The reference squeezes the pointer into
    // these narrow bands, and that squeeze is the entire travel the gradients
    // get: about one band period sideways and one rainbow stop vertically.
    vec2 background = vec2(
      mix(0.37, 0.63, pointer01.x),
      mix(0.33, 0.67, pointer01.y)
    );

    vec3 foil = foilColor(p, pointer01, background);
    vec3 lit = mix(
      base,
      blendColorDodge(base, foil),
      clamp(shine, 0.0, 1.0)
    );

    vec4 sheen = glareColor(p, pointer01, max(spread, 1e-3));

    // Hard-light, as v-regular specifies. Note that it is the source that picks
    // multiply or screen here, so where the sheen saturates to white it returns
    // white outright rather than shading what is underneath. That is the look
    // over dark full-art; over brighter artwork it veils, and the strength and
    // spread are the knobs for pulling it back.
    return mix(
      lit,
      blendHardLight(lit, sheen.rgb),
      sheen.a * 0.5 * clamp(glare, 0.0, 1.0)
    );
  }
`;

const FOIL_VERTEX = /* glsl */ `
  uniform mat4 uCardFromPhoto;

  varying vec2 vUv;
  varying vec3 vCard;

  void main() {
    vUv = uv;

    // This vertex in the card's frame, so the foil can solve for the card plane
    vCard = (uCardFromPhoto * vec4(position, 1.0)).xyz;

    gl_Position =
      projectionMatrix *
      modelViewMatrix *
      vec4(position, 1.0);
  }
`;

const FOIL_FRAGMENT = /* glsl */ `
  uniform sampler2D uPhoto;
  uniform sampler2D uMask;
  uniform vec2 uMaskFit;
  uniform vec2 uPointer;
  uniform float uHover;
  uniform float uIntensity;
  uniform float uGlareStrength;
  uniform float uGlareSpread;
  uniform vec3 uCardCamera;
  uniform vec2 uCardHalf;

  varying vec2 vUv;
  varying vec3 vCard;

  ${FOIL_CHUNK}

  void main() {
    vec3 photo = texture2D(uPhoto, vUv).rgb;

    // The mask may be cropped to the card aspect while the photo is wider, so
    // map it centre-aligned. Matching aspects make this the identity.
    vec2 maskUv = (vUv - 0.5) * uMaskFit + 0.5;
    float mask = texture2D(uMask, clamp(maskUv, vec2(0.0), vec2(1.0))).r;

    // Where the view ray through this fragment crosses the flat card plane
    // (z = 0 in card space), normalised to -1..1 to match the pointer's units.
    // This is what a decal on the card's front surface would show, so driving the
    // pattern from it stops the pattern riding the relief: a UV-driven pattern is
    // uniform on the displaced surface, which perspective then shears by depth.
    vec3 direction3 = vCard - uCardCamera;
    vec2 fp = vec2(0.0);

    if (abs(direction3.z) > 1e-5) {
      float t = -uCardCamera.z / direction3.z;

      fp = (uCardCamera + t * direction3).xy / uCardHalf;
    }

    // The foil is masked and scaled by its own strength; the sheen is neither,
    // the same way the reference's .card__glare sits over the whole card. Sharing
    // one strength across both layers is also what keeps it continuous across the
    // edge of the window, where the two meet at different foil strengths.
    float engaged = mix(0.35, 1.0, uHover);

    // The photo texture is sRGB, so sampling already decoded it to linear.
    // applyFoil works in gamma, so encode in and decode out.
    vec3 base = pow(photo, vec3(1.0 / 2.2));

    gl_FragColor = vec4(
      pow(
        applyFoil(
          base,
          fp,
          uPointer,
          mask * uIntensity * engaged,
          uGlareStrength * engaged,
          uGlareSpread
        ),
        vec3(2.2)
      ),
      1.0
    );

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FRAME_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;

    gl_Position =
      projectionMatrix *
      modelViewMatrix *
      vec4(position, 1.0);
  }
`;

const FRAME_FRAGMENT = /* glsl */ `
  uniform sampler2D uFrame;
  uniform sampler2D uMask;
  uniform vec2 uPointer;
  uniform float uHover;
  uniform float uIntensity;
  uniform float uGlareStrength;
  uniform float uGlareSpread;

  varying vec2 vUv;

  ${FOIL_CHUNK}

  void main() {
    vec4 art = texture2D(uFrame, vUv);
    float mask = texture2D(uMask, vUv).r;

    vec2 fp = vUv * 2.0 - 1.0;

    float engaged = mix(0.35, 1.0, uHover);

    vec3 base = pow(art.rgb, vec3(1.0 / 2.2));
    vec3 lit = pow(
      applyFoil(
        base,
        fp,
        uPointer,
        mask * uIntensity * engaged,
        uGlareStrength * engaged,
        uGlareSpread
      ),
      vec3(2.2)
    );

    // The artwork's alpha carries through untouched, so the window stays open
    gl_FragColor = vec4(lit, art.a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function PhotoLayer({
  open,
  settle,
  src,
  texture,
  mask,
  relief,
  overscan,
  holo,
  glareStrength,
  glareSpread,
  cardPointer,
}: PhotoLayerProps) {
  const gltf = useLoader(GLTFLoader, src);
  const [colorMap, maskMap] = useLoader(THREE.TextureLoader, [
    texture,
    mask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const liveRelief = useRef(0);
  const liveHolo = useRef(0);
  const liveGlare = useRef(0);

  const maxAnisotropy = useThree((state) =>
    state.gl.capabilities.getMaxAnisotropy(),
  );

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

  const uniforms = useMemo<FoilUniforms>(() => {
    const photoSize = textureSize(colorMap);
    const maskSize = textureSize(maskMap);
    const ratio =
      maskSize.width <= 1 || maskSize.height <= 1
        ? 1
        : maskSize.width /
          maskSize.height /
          (photoSize.width / photoSize.height);

    return {
      uPhoto: { value: colorMap },
      uMask: { value: maskMap },
      uMaskFit: {
        value:
          ratio < 1
            ? new THREE.Vector2(1 / ratio, 1)
            : new THREE.Vector2(1, ratio),
      },
      uPointer: { value: new THREE.Vector2() },
      uHover: { value: 0 },
      uIntensity: { value: holo },
      uGlareStrength: { value: glareStrength },
      uGlareSpread: { value: glareSpread },
      uCardFromPhoto: { value: new THREE.Matrix4() },
      uCardCamera: { value: new THREE.Vector3() },
      uCardHalf: {
        value: new THREE.Vector2(CARD_WIDTH / 2, CARD_HEIGHT / 2),
      },
    };
  }, [colorMap, maskMap]);

  const layer = useMemo(() => {
    const mesh = gltf.scene.getObjectByProperty("isMesh", true) as
      | THREE.Mesh
      | undefined;

    if (!mesh) {
      throw new Error(`${src} contains no mesh`);
    }

    const geometry = mesh.geometry;

    geometry.computeBoundingBox();

    const bounds = geometry.boundingBox;

    if (!bounds) {
      throw new Error(`${src} has no computable bounds`);
    }

    return {
      geometry,
      photoWidth: bounds.max.x - bounds.min.x,
      photoHeight: bounds.max.z - bounds.min.z,
      depthSpan: bounds.max.y - bounds.min.y,
      frontOffset: bounds.max.y,
      center: bounds.getCenter(new THREE.Vector3()),
    };
  }, [gltf, src]);

  useFrame((state, delta) => {
    const mesh = meshRef.current;
    const material = materialRef.current;

    if (!mesh) {
      return;
    }

    if (material) {
      (material.uniforms.uPointer as THREE.IUniform<THREE.Vector2>).value.copy(
        cardPointer.pointer,
      );
      material.uniforms.uHover.value = cardPointer.hover;

      easing.damp(liveHolo, "current", open ? holo : 0, settle * 0.8, delta);
      material.uniforms.uIntensity.value = liveHolo.current;

      easing.damp(
        liveGlare,
        "current",
        open ? glareStrength : 0,
        settle * 0.8,
        delta,
      );
      material.uniforms.uGlareStrength.value = liveGlare.current;
      material.uniforms.uGlareSpread.value = glareSpread;
    }

    const camera = state.camera as THREE.PerspectiveCamera;

    const distance = camera.position.z;

    easing.damp(liveRelief, "current", open ? relief : 0, settle * 0.8, delta);

    // A floor keeps the local matrix from going singular at exactly zero
    const liveDepth = Math.max(liveRelief.current, 1e-4);

    const depthPerScale = liveDepth * layer.depthSpan;

    const widthScale =
      (CARD_WIDTH * distance) /
      Math.max(layer.photoWidth * distance - CARD_WIDTH * depthPerScale, 1e-4);
    const heightScale =
      (CARD_HEIGHT * distance) /
      Math.max(
        layer.photoHeight * distance - CARD_HEIGHT * depthPerScale,
        1e-4,
      );

    const scale = Math.max(widthScale, heightScale) * overscan;

    mesh.scale.set(scale, scale * liveDepth, scale);
    mesh.position.set(
      -scale * layer.center.x,
      scale * layer.center.z,
      -scale * liveDepth * layer.frontOffset - PLANE_CLEARANCE,
    );

    if (material) {
      mesh.updateMatrix();

      (
        material.uniforms.uCardFromPhoto as THREE.IUniform<THREE.Matrix4>
      ).value.copy(mesh.matrix);
      (
        material.uniforms.uCardCamera as THREE.IUniform<THREE.Vector3>
      ).value.copy(cardPointer.camera);
    }
  });

  return (
    <mesh
      ref={meshRef}
      geometry={layer.geometry}
      rotation={[Math.PI / 2, 0, 0]}
    >
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={FOIL_VERTEX}
        fragmentShader={FOIL_FRAGMENT}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function CardFrame({
  open,
  settle,
  frame,
  frameMask,
  holo,
  glareStrength,
  glareSpread,
  cardPointer,
}: CardFrameProps) {
  const [frameMap, maskMap] = useLoader(THREE.TextureLoader, [
    frame,
    frameMask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const liveHolo = useRef(0);
  const liveGlare = useRef(0);

  const maxAnisotropy = useThree((state) =>
    state.gl.capabilities.getMaxAnisotropy(),
  );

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

  const geometry = useMemo(
    () => new RoundedPlaneGeometry(CARD_WIDTH, CARD_HEIGHT, CARD_RADIUS),
    [],
  );

  const uniforms = useMemo<FrameUniforms>(() => {
    return {
      uFrame: { value: frameMap },
      uMask: { value: maskMap },
      uPointer: { value: new THREE.Vector2() },
      uHover: { value: 0 },
      uIntensity: { value: holo },
      uGlareStrength: { value: glareStrength },
      uGlareSpread: { value: glareSpread },
    };
  }, [frameMap, maskMap]);

  useFrame((_state, delta) => {
    const material = materialRef.current;

    if (!material) {
      return;
    }

    (material.uniforms.uPointer as THREE.IUniform<THREE.Vector2>).value.copy(
      cardPointer.pointer,
    );
    material.uniforms.uHover.value = cardPointer.hover;

    easing.damp(liveHolo, "current", open ? holo : 0, settle * 0.8, delta);
    material.uniforms.uIntensity.value = liveHolo.current;

    easing.damp(
      liveGlare,
      "current",
      open ? glareStrength : 0,
      settle * 0.8,
      delta,
    );
    material.uniforms.uGlareStrength.value = liveGlare.current;
    material.uniforms.uGlareSpread.value = glareSpread;
  });

  return (
    <mesh
      geometry={geometry}
      position={[0, 0, FRAME_CLEARANCE]}
      renderOrder={1}
      raycast={() => null}
    >
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={FRAME_VERTEX}
        fragmentShader={FRAME_FRAGMENT}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

export function Card({
  src,
  texture,
  mask,
  frame,
  frameMask,
  relief,
  overscan,
  holo,
  frameHolo,
  glareStrength,
  glareSpread,
  maxTilt,
  open = true,
  settle = CARD_DEFAULTS.settle,
  tiltTargetRef,
}: CardProps) {
  const group = useRef<THREE.Group>(null);
  const hovered = useRef(false);
  const local = useRef<THREE.Vector2>(new THREE.Vector2());
  const cardPointer = useRef<CardPointer>({
    pointer: new THREE.Vector2(),
    hover: 0,
    camera: new THREE.Vector3(),
  });
  const cardRef = useRef<THREE.Mesh>(null);
  const cardInverse = useRef<THREE.Matrix4>(new THREE.Matrix4());
  const geometry = useMemo(
    () => new RoundedPlaneGeometry(CARD_WIDTH, CARD_HEIGHT, CARD_RADIUS),
    [],
  );

  const tiltLimit = THREE.MathUtils.degToRad(maxTilt);

  useFrame((state, delta) => {
    const camera = state.camera as THREE.PerspectiveCamera;

    camera.position.z = cardCameraDistance(camera.fov, camera.aspect);

    if (!group.current) {
      return;
    }

    const engaged = open && hovered.current;

    const tiltX = engaged ? local.current.y * tiltLimit : 0;
    const tiltY = engaged ? -local.current.x * tiltLimit : 0;

    easing.dampE(group.current.rotation, [tiltX, tiltY, 0], 0.25, delta);
    easing.damp3(group.current.scale, engaged ? 1.04 : 1, 0.3, delta);

    if (tiltTargetRef?.current && tiltLimit > 0) {
      const style = tiltTargetRef.current.style;
      style.setProperty(
        "--tilt-x",
        (-group.current.rotation.y / tiltLimit).toFixed(4),
      );
      style.setProperty(
        "--tilt-y",
        (group.current.rotation.x / tiltLimit).toFixed(4),
      );
    }

    easing.damp2(
      cardPointer.current.pointer,
      engaged ? [local.current.x, local.current.y] : [0, 0],
      0.2,
      delta,
    );
    easing.damp(cardPointer.current, "hover", engaged ? 1 : 0, 0.3, delta);

    if (cardRef.current) {
      cardRef.current.updateWorldMatrix(true, false);
      cardInverse.current.copy(cardRef.current.matrixWorld).invert();
      cardPointer.current.camera
        .copy(camera.position)
        .applyMatrix4(cardInverse.current);
    }
  });

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!event.uv) {
      return;
    }

    local.current.set(event.uv.x * 2 - 1, event.uv.y * 2 - 1);
  };

  return (
    <group ref={group}>
      <mesh
        ref={cardRef}
        geometry={geometry}
        onPointerOver={() => {
          hovered.current = true;
        }}
        onPointerOut={() => {
          hovered.current = false;
        }}
        onPointerMove={onPointerMove}
      >
        <MeshPortalMaterial blur={0} resolution={512}>
          <color attach="background" args={["#000000"]} />
          <PhotoLayer
            open={open}
            settle={settle}
            src={src}
            texture={texture}
            mask={mask}
            relief={relief}
            overscan={overscan}
            holo={holo}
            glareStrength={glareStrength}
            glareSpread={glareSpread}
            cardPointer={cardPointer.current}
          />
        </MeshPortalMaterial>
      </mesh>

      <CardFrame
        open={open}
        settle={settle}
        frame={frame}
        frameMask={frameMask}
        holo={frameHolo}
        glareStrength={glareStrength}
        glareSpread={glareSpread}
        cardPointer={cardPointer.current}
      />
    </group>
  );
}

export function TradingCard({
  src = "/images/manny-pacquiao/mesh.glb",
  texture = "/images/manny-pacquiao/texture.webp",
  frame = "/images/manny-pacquiao/frame.webp",
  mask,
  frameMask,
  relief = CARD_DEFAULTS.relief,
  overscan = CARD_DEFAULTS.overscan,
  holo = CARD_DEFAULTS.holo,
  frameHolo = CARD_DEFAULTS.frameHolo,
  glareStrength = CARD_DEFAULTS.glareStrength,
  glareSpread = CARD_DEFAULTS.glareSpread,
  maxTilt = CARD_DEFAULTS.maxTilt,
  className = "",
}: TradingCardProps) {
  return (
    <div className={`h-dvh w-full overflow-hidden ${className}`}>
      <Canvas flat dpr={[1, 2]} camera={{ fov: 40, position: [0, 0, 6] }}>
        <Card
          src={src}
          texture={texture}
          mask={mask}
          frame={frame}
          frameMask={frameMask}
          relief={relief}
          overscan={overscan}
          holo={holo}
          frameHolo={frameHolo}
          glareStrength={glareStrength}
          glareSpread={glareSpread}
          maxTilt={maxTilt}
        />
      </Canvas>
    </div>
  );
}
