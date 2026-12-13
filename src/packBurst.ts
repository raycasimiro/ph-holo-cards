import * as THREE from "three";

export const BURST = {
  color: "#5ff2ee",
  intensity: 0.85,
  rays: 14,
  rayDrift: 1.8,
  bloom: 0.8,
};

export const BURST_PACK_WIDTH = 2.7;
const RIM_DEPTH_DEFAULT = 0.3;
const SPARKLES = 180;
const GLOW_FADE_START = 0;
const GLOW_FADE_END = 0.6;

export interface PackBurst {
  group: THREE.Group;
  free: THREE.Group;
  placeFree(matrix: THREE.Matrix4): void;
  update(t: number, now: number, fade: number, pointScale: number): void;
  dispose(): void;
}

export function createPackBurst(rimDepth = RIM_DEPTH_DEFAULT): PackBurst {
  const group = new THREE.Group();
  group.visible = false;
  const free = new THREE.Group();
  free.visible = false;
  free.matrixAutoUpdate = false;
  const color = new THREE.Color(BURST.color);
  const time = { value: 0 };
  const shared = {
    uTime: time,
    uColor: { value: color },
    uBloom: { value: BURST.bloom },
  };
  const disposables: { dispose(): void }[] = [];
  const effect = (
    parameters: THREE.ShaderMaterialParameters,
  ): THREE.ShaderMaterial => {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      ...parameters,
    });
    disposables.push(material);
    return material;
  };
  const add = (object: THREE.Mesh | THREE.Points, parent = group) => {
    object.raycast = () => {};
    object.frustumCulled = false;
    disposables.push(object.geometry);
    parent.add(object);
    return object;
  };

  const raysMaterial = effect({
    uniforms: {
      ...shared,
      uOpacity: { value: 0 },
      uReveal: { value: 0 },
      uCount: { value: BURST.rays },
      uSpeed: { value: BURST.rayDrift },
    },
    vertexShader: `
      varying vec2 vP;
      void main() {
        vP = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uOpacity, uReveal, uCount, uSpeed, uBloom;
      uniform vec3 uColor;
      varying vec2 vP;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec2 p = vP;
        float r = length(p);
        if (p.y < 0.0) discard;
        float a = atan(p.x, p.y) / 3.14159 + 0.5;
        float acc = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float dir = mod(fi, 2.0) == 0.0 ? 1.0 : -1.0;
          float n = a * uCount * (1.0 + fi * 0.53) + uTime * uSpeed * 0.06 * dir;
          float id = floor(n), f = fract(n), h = hash(id * 1.37 + fi * 19.1);
          float w = mix(0.02, 0.1, hash(id * 7.13 + fi));
          float flick = 0.55 + 0.45 * sin(uTime * (0.8 + h * 2.5) + h * 40.0);
          float len = mix(3.0, 10.0, hash(id * 3.3 + fi * 5.0));
          float d = abs(f - 0.5);
          float ray = smoothstep(w, 0.0, d) + uBloom * 0.35 * smoothstep(w * 3.0, 0.0, d);
          acc += ray * step(0.4, h) * flick * (0.25 + 0.5 * h)
            * smoothstep(len, len * 0.35, r) * (i == 0 ? 1.0 : 0.55);
        }
        float horizon = smoothstep(0.02, 0.3, p.y / max(r, 1e-3));
        float nearFade = smoothstep(0.25, 1.3, r);
        float reveal = smoothstep(uReveal, uReveal - 2.5, r);
        float haze = exp(-r * 0.9) * (0.07 + 0.08 * uBloom);
        float v = (acc * nearFade + haze) * horizon * reveal * uOpacity;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35), v);
      }`,
  });
  const raysGeometry = new THREE.PlaneGeometry(22, 11);
  raysGeometry.translate(0, 5.5, 0);
  const rays = add(new THREE.Mesh(raysGeometry, raysMaterial), free);
  rays.position.z = -0.7;

  const glowMaterial = effect({
    uniforms: { ...shared, uAmount: { value: 0 } },
    vertexShader: UV_VERTEX,
    fragmentShader: `
      uniform float uAmount, uBloom;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 d = vUv - vec2(0.5, 0.3);
        float edge = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x)
          * smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float v = exp(-(d.x * d.x * 14.0 + d.y * d.y * 120.0)) * edge * uAmount;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.4), v * (0.55 + 0.25 * uBloom));
      }`,
  });
  const glow = add(new THREE.Mesh(new THREE.PlaneGeometry(5, 3), glowMaterial));
  glow.position.set(0, 0.6, -0.3);

  const rimMaterial = effect({
    uniforms: { ...shared, uAmount: { value: 0 } },
    vertexShader: UV_VERTEX,
    fragmentShader: `
      uniform float uAmount, uBloom;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float x = (vUv.x - 0.5) * 3.2, y = (vUv.y - 0.5) * 0.5;
        float d = abs(y);
        float core = exp(-d * d * 14000.0);
        float halo = exp(-d * d * 400.0) * (0.3 + 0.3 * uBloom);
        float ends = smoothstep(1.45, 0.2, abs(x));
        float v = (core + halo) * ends * uAmount;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.8), v);
      }`,
  });
  const rim = add(
    new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.5), rimMaterial),
  );
  rim.position.set(0, 0, rimDepth);

  const seeds = new Float32Array(SPARKLES * 4);
  for (let i = 0; i < seeds.length; i += 1) {
    seeds[i] = Math.random();
  }
  const sparkleGeometry = new THREE.BufferGeometry();
  sparkleGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(SPARKLES * 3), 3),
  );
  sparkleGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
  const sparkleMaterial = effect({
    uniforms: { ...shared, uAmount: { value: 0 }, uScale: { value: 1 } },
    vertexShader: `
      uniform float uTime, uAmount, uScale;
      attribute vec4 aSeed;
      varying float vA;
      void main() {
        float life = 1.6 + aSeed.w * 1.8;
        float t = fract((uTime + aSeed.x * 10.0) / life);
        vec3 p = vec3(
          (aSeed.y - 0.5) * 2.6 * (0.7 + t * 0.8),
          -0.05 + t * (1.1 + aSeed.z * 2.6),
          (aSeed.z - 0.5) * 0.9
        );
        float tw = 0.5 + 0.5 * sin(uTime * (4.0 + aSeed.w * 6.0) + aSeed.x * 30.0);
        vA = smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.55, t) * uAmount * (0.35 + 0.65 * tw);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.05 + aSeed.w * 0.16) * (0.6 + 0.6 * tw) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uBloom;
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        float core = exp(-r * r * 140.0) + exp(-r * r * 30.0) * 0.3 * uBloom;
        float flare = (exp(-abs(c.x) * 70.0) * exp(-abs(c.y) * 7.0)
          + exp(-abs(c.y) * 70.0) * exp(-abs(c.x) * 7.0)) * 0.8;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.8), (core + flare) * vA);
      }`,
  });
  add(new THREE.Points(sparkleGeometry, sparkleMaterial), free);

  const update: PackBurst["update"] = (t, now, fade, pointScale) => {
    const on = t >= 0 && fade > 0;
    group.visible = on;
    free.visible = on;
    if (!on) {
      return;
    }

    time.value = now;
    const strength = BURST.intensity * fade;
    rimMaterial.uniforms.uAmount.value =
      easeOut(t / 0.2) * (1 + 1.5 * Math.exp(-t * 5)) * strength;
    const glowOut = clamp(
      (t - GLOW_FADE_START) / (GLOW_FADE_END - GLOW_FADE_START),
    );
    glowMaterial.uniforms.uAmount.value =
      easeOut((t - 0.05) / 0.2) *
      (0.8 + 0.9 * Math.exp(-(t - 0.1) * 3)) *
      (1 - glowOut * glowOut * (3 - 2 * glowOut)) *
      strength;
    raysMaterial.uniforms.uReveal.value = 0.5 + easeOut((t - 0.12) / 1.1) * 12;
    raysMaterial.uniforms.uOpacity.value =
      clamp((t - 0.1) / 0.15) *
      (1 + 1.6 * Math.exp(-Math.max(0, t - 0.2) * 3.5)) *
      strength;
    sparkleMaterial.uniforms.uAmount.value = clamp((t - 0.1) / 0.4) * strength;
    sparkleMaterial.uniforms.uScale.value = pointScale;
  };

  return {
    group,
    free,
    placeFree(matrix) {
      free.matrix.copy(matrix);
      free.matrixWorldNeedsUpdate = true;
    },
    update,
    dispose() {
      disposables.forEach((item) => item.dispose());
    },
  };
}

const UV_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

function clamp(x: number) {
  return Math.min(1, Math.max(0, x));
}

function easeOut(x: number) {
  return 1 - (1 - clamp(x)) ** 3;
}
