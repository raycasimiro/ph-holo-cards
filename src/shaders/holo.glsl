// Everything below is in card units: the card is 1 unit tall, centered on the
// origin, y up. CARD_W (the card's aspect ratio) is injected via
// ShaderMaterial `defines` from cardMetrics.ts so it can't drift; the
// per-card foil tuning comes in as uniforms.
#define CARD_H 1.0

uniform float uFoilBandPeriod;
uniform float uFoilBandContrast;

// The diagonal foil bands run at 133 degrees, measured from straight up going
// clockwise. This is that angle as a unit direction vector.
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

// Color-dodge: brightens the base by the blend color. Black stays black, which
// is what keeps the dark parts of the foil pattern invisible over the artwork.
vec3 blendColorDodge(vec3 base, vec3 blend) {
  return clamp(base / max(1.0 - blend, 1e-4), 0.0, 1.0);
}

// Screen: lightens by the blend color, and unlike color-dodge it shows the
// blend color even over pure black.
vec3 blendScreen(vec3 base, vec3 blend) {
  return 1.0 - (1.0 - base) * (1.0 - blend);
}

// Color-dodge and hard-light barely register over dark artwork (dodge leaves
// black untouched). These fade in a screen blend as the base gets darker, so
// the foil crests and the glare still read there. 0 = off, 1 = full screen
// over pure black. Bright areas are unaffected either way.
#define FOIL_DARK_LIFT 0.6
#define GLARE_DARK_LIFT 0.8

// How bright a color looks. Same idea as the luma function further down, but
// with slightly different perceptual weights.
float lum(vec3 color) {
  return dot(color, vec3(0.3, 0.59, 0.11));
}

// If a color has channels below 0 or above 1, pull it back into the valid
// range while keeping the same overall brightness. Prevents the fancier blends
// below from producing out-of-range colors.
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

/**
 * Hue blend: keeps the base's brightness and colorfulness, and takes only the
 * hue from the top layer. The diagonal bands underneath decide how bright the
 * foil is; this decides what color that brightness ends up as. Most of the
 * final look hangs on this one blend.
 */
vec3 blendHue(vec3 base, vec3 blend) {
  float low = min(min(blend.r, blend.g), blend.b);
  float high = max(max(blend.r, blend.g), blend.b);
  float baseSat =
    max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);

  // Rescale the blend so it has the base's colorfulness (saturation)
  vec3 hue = high > low ? (blend - low) * baseSat / (high - low) : vec3(0.0);

  // Then shift its brightness to match the base
  return clipColor(hue + (lum(base) - lum(hue)));
}

vec3 saturate3(vec3 color, float amount) {
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

  return mix(vec3(luma), color, amount);
}

/**
 * Applies brightness, contrast, then saturation in that order (the order
 * matters: it changes the result). The clamp at the end does real work: it
 * crushes the dark parts of the bands to solid black so only the bright
 * crests survive.
 */
vec3 colorFilter(vec3 color, float brightness, float contrast, float saturation) {
  color *= brightness;
  color = (color - 0.5) * contrast + 0.5;

  return clamp(saturate3(color, saturation), 0.0, 1.0);
}

/**
 * For a point on the card, how far it sits along the tilted band pattern,
 * measured in whole periods.
 *
 * sizeX controls how thick the bands are (bigger = thicker), and posX slides
 * them side-to-side as the pointer moves.
 */
float diagonalPhase(vec2 p, float sizeX, float posX) {
  float imageW = CARD_W * sizeX;

  // Where the pattern's left edge sits. Since the pattern is always wider than
  // the card, this ends up negative — the pattern hangs off to the left.
  float left = CARD_W * -0.5 + (CARD_W - imageW) * posX;
  vec2 centre = vec2(left + imageW * 0.5, 0.0);

  // How long the gradient line is. It runs through the center of the box,
  // long enough that both ends line up with the opposite corners.
  float span = abs(imageW * FOIL_ANGLE.x) + abs(CARD_H * FOIL_ANGLE.y);

  // Divide by one repeat's length so the return value is "how many periods
  // we've traveled". 12% picked to get a nice number of bands across the card;
  // the color stops below are written as fractions of a period, so they still
  // land in the right place if this changes.
  return (dot(p - centre, FOIL_ANGLE) + span * 0.5) / (uFoilBandPeriod * span);
}

/**
 * The colors along one repeat of the diagonal pattern: mostly dark navy,
 * ramping up to a pale cyan area with a brighter peak in the middle. Looks
 * wide here — the contrast filter downstream is what pinches it into the thin
 * bright band you actually see.
 */
vec3 diagonalColor(float phase) {
  // #0e152e, hsl(180, 10%, 60%) and hsl(180, 29%, 66%)
  const vec3 NAVY = vec3(0.05490, 0.08235, 0.18039);
  const vec3 EDGE = vec3(0.56000, 0.64000, 0.64000);
  const vec3 CREST = vec3(0.56140, 0.75860, 0.75860);

  // Stops written as fractions of one period, so they still look right if the
  // band spacing above changes.
  float f = fract(phase);
  vec3 band = mix(NAVY, EDGE, clamp(f / 0.3166667, 0.0, 1.0));

  band = mix(band, CREST, clamp(1.0 - abs(f - 0.375) / 0.0583333, 0.0, 1.0));

  return mix(band, NAVY, clamp((f - 0.4333333) / 0.4, 0.0, 1.0));
}

/**
 * How far up a point sits along the vertical rainbow gradient, in periods.
 *
 * sizeY is intentionally huge — a full rainbow stretched across 4–7 card
 * heights — so only about half a rainbow shows on any given card. More cycles
 * than that and the foil starts looking like a printed rainbow instead of
 * light catching on metal.
 */
float rainbowPhase(float y, float sizeY, float posY) {
  float imageH = CARD_H * sizeY;

  // The angle convention puts 0 straight up, so we measure from the bottom
  // of the image.
  float fromBottom = y - CARD_H * 0.5 - (imageH - CARD_H) * posY + imageH;

  // Colors run between 5% and 35% up the image, so one repeat is 30% of it
  return (fromBottom - 0.05 * imageH) / (0.3 * imageH);
}

// A triangular weight that wraps around at 6. Any point on the rainbow sits
// between two stops, and this returns how much weight one of them gets —
// avoids any if/else and wraps for free.
float sunpillarWeight(float index, float stop) {
  float gap = abs(index - stop);

  return max(0.0, 1.0 - min(gap, 6.0 - gap));
}

/**
 * Blends between six rainbow colors based on a position. Only the color of
 * the result matters in the end — the hue blend downstream throws away
 * whatever brightness this returns.
 */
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
 * A soft darkening layer at the base of the stack: mostly transparent near
 * the pointer, up to 25% opaque out at the far corner. Only the opacity
 * varies, so that's all this returns.
 */
float shadeAlpha(vec2 p, vec2 pointer, vec2 background) {
  // The image is twice the card's width, same height
  float imageW = CARD_W * 2.0;
  float left = CARD_W * -0.5 + (CARD_W - imageW) * background.x;

  vec2 centre = vec2(
    left + imageW * pointer.x,
    CARD_H * (0.5 - pointer.y)
  );

  // Distance to the furthest corner of the image from wherever we are
  vec2 corner = max(
    abs(centre - vec2(left, CARD_H * -0.5)),
    abs(centre - vec2(left + imageW, CARD_H * 0.5))
  );

  float n = length(p - centre) / max(length(corner), 1e-4);
  float alpha = mix(0.1, 0.15, clamp((n - 0.12) / 0.08, 0.0, 1.0));

  return mix(alpha, 0.25, clamp((n - 0.2) / 1.0, 0.0, 1.0));
}

/**
 * One layer of the foil: takes the diagonal bands, darkens them where the
 * shade is stronger, then re-colors the whole thing with the rainbow. The
 * reference layers a grain texture on top of this, which is skipped here —
 * it needs an image asset and only adds subtle grit.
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

  // Darken the bands more where the shade is stronger. Shade caps at 25%, so
  // the bands mostly stay visible — they just fade toward the corners.
  vec3 lit = mix(bands, blendHardLight(vec3(0.0), bands), shade);

  float hue = fract(rainbowPhase(p.y, rainbowSize, rainbowPos)) * 6.0;

  return blendHue(lit, sunpillar(hue + palette));
}

/** The finished foil pattern, before it goes over the artwork. */
vec3 foilColor(vec2 p, vec2 pointer, vec2 background) {
  float shade = shadeAlpha(p, pointer, background);

  // First layer: chunky bands, tall rainbow, slides one way with the pointer
  vec3 shine = foilStack(p, 3.0, background.x, 7.0, background.y, 0.0, shade);

  // Second layer: finer bands, shorter rainbow, palette shifted, and it slides
  // the *other* way (note the negated background.x). The two layers cross as
  // the pointer moves, and that crossing is where the movement comes from.
  vec3 crossing =
    foilStack(p, 1.95, -background.x, 4.0, background.y, 5.0, shade);

  crossing = colorFilter(crossing, 1.0, 2.5, 1.75);

  // The reference uses contrast(2.95), which turns almost everything black
  // except the very brightest band peaks. FOIL_BAND_CONTRAST is injected from
  // cardMetrics.ts — higher pinches bands into thinner crests, lower widens.
  return colorFilter(blendSoftLight(shine, crossing), 0.8, uFoilBandContrast, 0.65);
}

/**
 * The white highlight that follows the pointer. Fades from white at the
 * pointer out to near-black at the far corner. Returns an alpha too because
 * the mixing below expects premultiplied colors — the unpremultiply happens
 * on the way out.
 *
 * The spread knob scales the whole radius the stops are measured against,
 * so it moves the entire falloff in one shot.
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

  // Three stops: bright white, a barely-tinted gray at 33% opacity, near-black
  // at 90%. The gray and black are stored premultiplied.
  const vec4 NEAR = vec4(1.0, 1.0, 1.0, 1.0);
  const vec4 MID = vec4(0.173646, 0.178200, 0.182754, 0.33);
  const vec4 FAR = vec4(0.18, 0.18, 0.18, 0.9);

  // The reference uses straight linear ramps here — we use smoothstep instead.
  // The gentle curve at both ends is what makes the highlight look like light
  // sliding across a curved surface, not a flashlight cone laid flat.
  vec4 glare = mix(NEAR, MID, smoothstep(0.0, 0.45, n));

  glare = mix(glare, FAR, smoothstep(0.45, 1.3, n));

  return vec4(
    colorFilter(glare.rgb / max(glare.a, 1e-4), 0.9, 1.75, 1.0),
    glare.a
  );
}

/**
 * Puts the foil and the sheen highlight on top of the artwork.
 *
 * The input has to be in gamma space, not the linear space Three.js uses by
 * default, because the blend modes were designed for gamma. Encode before
 * calling this and decode after, or color-dodge lands nowhere near the
 * reference.
 *
 * The shine is masked (only where the artwork wants foil); the highlight is
 * unmasked, because the whole card catches light whether or not that part of
 * it is foiled.
 */
vec3 applyFoil(
  vec3 base,
  vec2 fp,
  vec2 pointer,
  float shine,
  float glare,
  float spread
) {
  // Convert to card units so the percentages above make sense
  vec2 p = vec2(fp.x * CARD_W, fp.y * CARD_H) * 0.5;

  // Convert the pointer from Three.js's -1..1 y-up to 0..1 y-down
  vec2 pointer01 = vec2(pointer.x, -pointer.y) * 0.5 + 0.5;

  // Squash the pointer into a narrow range. This is all the travel the foil
  // pattern gets: about one band period sideways and one rainbow stop
  // vertically.
  vec2 background = vec2(
    mix(0.37, 0.63, pointer01.x),
    mix(0.33, 0.67, pointer01.y)
  );

  vec3 foil = foilColor(p, pointer01, background);

  // 1 over black, fading to 0 by mid-gray
  float darkness = 1.0 - smoothstep(0.0, 0.5, lum(base));

  vec3 dodged = blendColorDodge(base, foil);
  vec3 foiled = mix(
    dodged,
    max(dodged, blendScreen(base, foil)),
    darkness * FOIL_DARK_LIFT
  );
  vec3 lit = mix(base, foiled, clamp(shine, 0.0, 1.0));

  vec4 sheen = glareColor(p, pointer01, max(spread, 1e-3));

  // Hard-light for the highlight, as the reference specifies. Where the sheen
  // is bright white, hard-light returns white outright instead of tinting
  // what's underneath. That reads great over dark full-art but can wash out
  // brighter artwork — the glare strength and spread knobs are for pulling
  // it back in that case.
  vec3 hard = blendHardLight(lit, sheen.rgb);
  vec3 highlighted = mix(
    hard,
    max(hard, blendScreen(lit, sheen.rgb)),
    darkness * GLARE_DARK_LIFT
  );

  return mix(lit, highlighted, sheen.a * 0.5 * clamp(glare, 0.0, 1.0));
}
