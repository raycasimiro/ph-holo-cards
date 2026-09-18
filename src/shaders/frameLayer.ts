import { HOLO_GLSL } from "./holo";

export const FRAME_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;

    gl_Position =
      projectionMatrix *
      modelViewMatrix *
      vec4(position, 1.0);
  }
`;

export const FRAME_FRAGMENT = /* glsl */ `
  uniform sampler2D uFrame;
  uniform sampler2D uMask;
  uniform vec2 uPointer;
  uniform float uHover;
  uniform float uIntensity;
  uniform float uGlareStrength;
  uniform float uGlareSpread;

  varying vec2 vUv;

  ${HOLO_GLSL}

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

    gl_FragColor = vec4(lit, art.a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
