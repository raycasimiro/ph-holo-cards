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

#include "./holo.glsl"

void main() {
  vec3 photo = texture2D(uPhoto, vUv).rgb;

  vec2 maskUv = (vUv - 0.5) * uMaskFit + 0.5;
  float mask = texture2D(uMask, clamp(maskUv, vec2(0.0), vec2(1.0))).r;

  vec3 direction3 = vCard - uCardCamera;
  vec2 fp = vec2(0.0);

  if (abs(direction3.z) > 1e-5) {
    float t = -uCardCamera.z / direction3.z;

    fp = (uCardCamera + t * direction3).xy / uCardHalf;
  }

  float engaged = mix(0.35, 1.0, uHover);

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
