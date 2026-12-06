#define CARD_H 1.0

uniform float uFoilBandPeriod;
uniform float uFoilBandContrast;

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

vec3 blendColorDodge(vec3 base, vec3 blend) {
  return clamp(base / max(1.0 - blend, 1e-4), 0.0, 1.0);
}

vec3 blendScreen(vec3 base, vec3 blend) {
  return 1.0 - (1.0 - base) * (1.0 - blend);
}

#define FOIL_DARK_LIFT 0.6
#define GLARE_DARK_LIFT 0.8

float lum(vec3 color) {
  return dot(color, vec3(0.3, 0.59, 0.11));
}

vec3 clipColor(vec3 color) {
  float l = lum(color);
  float low = min(min(color.r, color.g), color.b);
  float high = max(max(color.r, color.g), color.b);

  if (low < 0.0) {
    color = l + (color - l) * l / max(l - low, 1e-6);
  }

  if (high > 1.0) {
    color = l + (color - l) * (1.0 - l) / max(high - l, 1e-6);
  }

  return color;
}

vec3 blendHue(vec3 base, vec3 blend) {
  float low = min(min(blend.r, blend.g), blend.b);
  float high = max(max(blend.r, blend.g), blend.b);
  float baseSat =
    max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);

  vec3 hue = high > low ? (blend - low) * baseSat / (high - low) : vec3(0.0);

  return clipColor(hue + (lum(base) - lum(hue)));
}

vec3 saturate3(vec3 color, float amount) {
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

  return mix(vec3(luma), color, amount);
}

vec3 colorFilter(vec3 color, float brightness, float contrast, float saturation) {
  color *= brightness;
  color = (color - 0.5) * contrast + 0.5;

  return clamp(saturate3(color, saturation), 0.0, 1.0);
}

float diagonalPhase(vec2 p, float sizeX, float posX) {
  float imageW = CARD_W * sizeX;

  float left = CARD_W * -0.5 + (CARD_W - imageW) * posX;
  vec2 centre = vec2(left + imageW * 0.5, 0.0);

  float span = abs(imageW * FOIL_ANGLE.x) + abs(CARD_H * FOIL_ANGLE.y);

  return (dot(p - centre, FOIL_ANGLE) + span * 0.5) / (uFoilBandPeriod * span);
}

vec3 diagonalColor(float phase) {
  const vec3 NAVY = vec3(0.05490, 0.08235, 0.18039);
  const vec3 EDGE = vec3(0.56000, 0.64000, 0.64000);
  const vec3 CREST = vec3(0.56140, 0.75860, 0.75860);

  float f = fract(phase);
  vec3 band = mix(NAVY, EDGE, clamp(f / 0.3166667, 0.0, 1.0));

  band = mix(band, CREST, clamp(1.0 - abs(f - 0.375) / 0.0583333, 0.0, 1.0));

  return mix(band, NAVY, clamp((f - 0.4333333) / 0.4, 0.0, 1.0));
}

float rainbowPhase(float y, float sizeY, float posY) {
  float imageH = CARD_H * sizeY;

  float fromBottom = y - CARD_H * 0.5 - (imageH - CARD_H) * posY + imageH;

  return (fromBottom - 0.05 * imageH) / (0.3 * imageH);
}

float sunpillarWeight(float index, float stop) {
  float gap = abs(index - stop);

  return max(0.0, 1.0 - min(gap, 6.0 - gap));
}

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

float shadeAlpha(vec2 p, vec2 pointer, vec2 background) {
  float imageW = CARD_W * 2.0;
  float left = CARD_W * -0.5 + (CARD_W - imageW) * background.x;

  vec2 centre = vec2(
    left + imageW * pointer.x,
    CARD_H * (0.5 - pointer.y)
  );

  vec2 corner = max(
    abs(centre - vec2(left, CARD_H * -0.5)),
    abs(centre - vec2(left + imageW, CARD_H * 0.5))
  );

  float n = length(p - centre) / max(length(corner), 1e-4);
  float alpha = mix(0.1, 0.15, clamp((n - 0.12) / 0.08, 0.0, 1.0));

  return mix(alpha, 0.25, clamp((n - 0.2) / 1.0, 0.0, 1.0));
}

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

  vec3 lit = mix(bands, blendHardLight(vec3(0.0), bands), shade);

  float hue = fract(rainbowPhase(p.y, rainbowSize, rainbowPos)) * 6.0;

  return blendHue(lit, sunpillar(hue + palette));
}

vec3 foilColor(vec2 p, vec2 pointer, vec2 background) {
  float shade = shadeAlpha(p, pointer, background);

  vec3 shine = foilStack(p, 3.0, background.x, 7.0, background.y, 0.0, shade);

  vec3 crossing =
    foilStack(p, 1.95, -background.x, 4.0, background.y, 5.0, shade);

  crossing = colorFilter(crossing, 1.0, 2.5, 1.75);

  return colorFilter(blendSoftLight(shine, crossing), 0.8, uFoilBandContrast, 0.65);
}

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

  const vec4 NEAR = vec4(1.0, 1.0, 1.0, 1.0);
  const vec4 MID = vec4(0.173646, 0.178200, 0.182754, 0.33);
  const vec4 FAR = vec4(0.18, 0.18, 0.18, 0.9);

  vec4 glare = mix(NEAR, MID, smoothstep(0.0, 0.45, n));

  glare = mix(glare, FAR, smoothstep(0.45, 1.3, n));

  return vec4(
    colorFilter(glare.rgb / max(glare.a, 1e-4), 0.9, 1.75, 1.0),
    glare.a
  );
}

vec3 applyFoil(
  vec3 base,
  vec2 fp,
  vec2 pointer,
  float shine,
  float glare,
  float spread
) {
  vec2 p = vec2(fp.x * CARD_W, fp.y * CARD_H) * 0.5;

  vec2 pointer01 = vec2(pointer.x, -pointer.y) * 0.5 + 0.5;

  vec2 background = vec2(
    mix(0.37, 0.63, pointer01.x),
    mix(0.33, 0.67, pointer01.y)
  );

  vec3 foil = foilColor(p, pointer01, background);

  float darkness = 1.0 - smoothstep(0.0, 0.5, lum(base));

  vec3 dodged = blendColorDodge(base, foil);
  vec3 foiled = mix(
    dodged,
    max(dodged, blendScreen(base, foil)),
    darkness * FOIL_DARK_LIFT
  );
  vec3 lit = mix(base, foiled, clamp(shine, 0.0, 1.0));

  vec4 sheen = glareColor(p, pointer01, max(spread, 1e-3));

  vec3 hard = blendHardLight(lit, sheen.rgb);
  vec3 highlighted = mix(
    hard,
    max(hard, blendScreen(lit, sheen.rgb)),
    darkness * GLARE_DARK_LIFT
  );

  return mix(lit, highlighted, sheen.a * 0.5 * clamp(glare, 0.0, 1.0));
}
