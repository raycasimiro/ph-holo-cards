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
