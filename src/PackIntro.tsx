import {
  Environment,
  Lightformer,
  useGLTF,
  useTexture,
} from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { RefObject } from "react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CardEntry } from "./CardGallery";
import type { TileRect } from "./cardMetrics";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  cardCameraDistance,
  frameDelta,
  tileToWorld,
} from "./cardMetrics";
import { BURST_PACK_WIDTH, createPackBurst } from "./packBurst";

const PACK_URL = `${import.meta.env.BASE_URL}card-pack.glb`;
const PACK_ART_URL = `${import.meta.env.BASE_URL}pack-cover.webp`;
const PACK_SHINE_MASK_URL = `${import.meta.env.BASE_URL}pack-cover-mask.webp`;
const PACK_FOIL_URL = `${import.meta.env.BASE_URL}pack-foil.webp`;
const PACK_ART_MATERIAL = "Pack_Front_Art";
const RIP_URL = `${import.meta.env.BASE_URL}rip.mp3`;
const RIP_END_URL = `${import.meta.env.BASE_URL}rip-end.mp3`;
const BURST_URL = `${import.meta.env.BASE_URL}burst.mp3`;
const CRINKLE_URL = `${import.meta.env.BASE_URL}crinkle.mp3`;
const FLYOUT_URL = `${import.meta.env.BASE_URL}cards-flyout.mp3`;
const CRINKLE_START = 0.05;

const PACK_WIDTH = 0.51;
const PACK_HEIGHT = 0.73;
const CUT_Y = 0.31;

const SNAP_SWIPE = 0.28;
const TORN_START = 0.14;
const PEEL_SWIPE = 0.75;
const PEEL_FOLLOW = 14;
const PEEL_COMPLETE = 0.1;
const TENSION_STIFFNESS = 220;
const TENSION_DAMPING = 2 * 0.38 * Math.sqrt(TENSION_STIFFNESS);
const PULL_SHIFT = 0.06;
const PULL_ROLL = 0.12;
const PULL_TURN = 0.25;
const STRIP_FOLD = THREE.MathUtils.degToRad(165);
const STRIP_TWIST = THREE.MathUtils.degToRad(35);
const STRIP_LIFT = THREE.MathUtils.degToRad(10);
const STRIP_BONES = 8;
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const GUIDE_COLOR = new THREE.Color("#2ff3e0");
const GUIDE_HEIGHT = 0.02;
const GUIDE_DEPTH = 0.028;
const GUIDE_SWEEP_TIME = 2.2;
const GUIDE_FADE = 8;

const BURST_SCALE = PACK_WIDTH / BURST_PACK_WIDTH;
const drawingBuffer = new THREE.Vector2();
const BURST_ON_OPENING = new THREE.Matrix4()
  .makeScale(BURST_SCALE, BURST_SCALE, BURST_SCALE)
  .setPosition(0, CUT_Y, 0);
const burstFree = new THREE.Matrix4();
const mouthClip = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

const SNAP_RECOIL = 5;
const STRIP_FALL_TIME = 1.4;
const STRIP_FALL_DROP = 0.6;
const STRIP_FALL_FORWARD = 0.12;
const STRIP_FALL_TIP = 0.3;
const STRIP_FALL_DRAG = 0.1;
const STRIP_FLUTTER = 0.12;
const STRIP_FLUTTER_DRIFT = 0.025;
const OPEN_AFTER_DETACH = 0.35;

const LAUNCH_DELAY = 0.12;
const LAUNCH_GAP = 0.06;
const RISE_TIME = 0.32;
const PACK_DROP_DELAY = 0.2;
const PACK_DROP_TIME = 0.75;
const PACK_FADE_START = 0.45;
const PACK_FADE_END = 0.95;
const BURST_FADE_START = 0.6;
const BURST_FADE_END = 1.3;

const PACK_SHARE_OF_VIEW_HEIGHT = 0.5;
// The canvas runs this far past the bottom of 100lvh so it also covers the
// strip under iOS Safari 26's floating toolbar, which 100lvh stops short of.
// The camera keeps framing the 100lvh area, so the layout doesn't move.
const OVERSCAN_PX = 160;
const PACK_MAX_SHARE_OF_VIEW_WIDTH = 0.72;
const CARD_WIDTH_IN_PACK_WIDTHS = 0.85;
const STIFFNESS = 70;
const DAMPING = 2 * 0.78 * Math.sqrt(STIFFNESS);
const MAX_TILT = THREE.MathUtils.degToRad(35);
const TILT_SPEED = 3;

const PACK_FILES = [PACK_URL, PACK_ART_URL, PACK_SHINE_MASK_URL, PACK_FOIL_URL];
const DOWNLOAD_SHARE = 90;
const WARMUP_FRAMES = 2;

const finishedFiles = new Set<string>();
const fileListeners = new Set<() => void>();

function absoluteUrl(url: string) {
  return new URL(url, window.location.href).href;
}

function markFileDone(url: string) {
  finishedFiles.add(absoluteUrl(url));
  for (const listener of fileListeners) {
    listener();
  }
}

const managerItemEnd = THREE.DefaultLoadingManager.itemEnd;
THREE.DefaultLoadingManager.itemEnd = (url) => {
  managerItemEnd(url);
  markFileDone(url);
};

useGLTF.preload(PACK_URL);
useTexture.preload(PACK_ART_URL);
useTexture.preload(PACK_SHINE_MASK_URL);
useTexture.preload(PACK_FOIL_URL);

function cardImageUrls(card: CardEntry) {
  return [
    card.preview ?? card.texture,
    card.frame,
    card.mask,
    card.frameMask,
  ].filter((src): src is string => Boolean(src));
}

function useEasedPercent(target: number) {
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const gap = target - shownRef.current;
      shownRef.current = Math.min(
        target,
        shownRef.current + Math.max(gap * (1 - Math.exp(-dt * 8)), dt * 40),
      );
      setShown(shownRef.current);

      if (shownRef.current < target) {
        frame = requestAnimationFrame(tick);
      }
    };

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, [target]);

  return shown;
}

type Sounds = ReturnType<typeof createSounds>;

function createSounds() {
  const load = (url: string) => {
    const audio = new Audio(url);
    audio.preload = "auto";
    return audio;
  };
  return {
    crinkle: load(CRINKLE_URL),
    rip: load(RIP_URL),
    ripEnd: load(RIP_END_URL),
    burst: load(BURST_URL),
    flyout: load(FLYOUT_URL),
  };
}

function unlockSounds(sounds: Sounds) {
  for (const audio of Object.values(sounds)) {
    audio.muted = true;
    audio.play().then(
      () => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      },
      () => {
        audio.muted = false;
      },
    );
  }
}

function muteSounds(sounds: Sounds) {
  for (const audio of Object.values(sounds)) {
    audio.muted = true;
  }
}

interface IntroControl {
  autoTear: boolean;
}

interface PackIntroProps {
  cards: CardEntry[];
  measure: (id: string) => TileRect | null;
  onLand: (id: string) => void;
  onDone: () => void;
}

export function PackIntro({ cards, measure, onLand, onDone }: PackIntroProps) {
  const [pageTop] = useState(() => window.scrollY);
  const control = useRef<IntroControl>({ autoTear: false });
  const [ready, setReady] = useState(false);
  const [filesDone, setFilesDone] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [opened, setOpened] = useState(false);
  const sounds = useMemo(createSounds, []);
  const [askSound, setAskSound] = useState(
    () => window.matchMedia("(pointer: coarse)").matches,
  );
  const files = useMemo(
    () => [
      ...new Set(
        [...PACK_FILES, ...cards.flatMap(cardImageUrls)].map(absoluteUrl),
      ),
    ],
    [cards],
  );
  const processingSteps = cards.length + WARMUP_FRAMES;
  const target = ready
    ? 100
    : (DOWNLOAD_SHARE * filesDone) / files.length +
      ((100 - DOWNLOAD_SHARE) * processed) / processingSteps;
  const progress = useEasedPercent(target);
  const percent = Math.floor(progress);
  const revealed = ready && percent === 100;
  const promptingSound = revealed && askSound;

  const chooseSound = (on: boolean) => {
    if (on) {
      unlockSounds(sounds);
    } else {
      muteSounds(sounds);
    }
    setAskSound(false);
  };

  useEffect(() => {
    const count = () =>
      setFilesDone(files.filter((file) => finishedFiles.has(file)).length);

    fileListeners.add(count);
    for (const src of cards.flatMap(cardImageUrls)) {
      loadImage(src).catch(() => {});
    }
    count();

    return () => {
      fileListeners.delete(count);
    };
  }, [cards, files]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onDone();
        return;
      }

      if (
        revealed &&
        !promptingSound &&
        (event.key === "Enter" || event.key === " ") &&
        !(
          event.target instanceof HTMLButtonElement ||
          event.target instanceof HTMLAnchorElement
        )
      ) {
        event.preventDefault();
        control.current.autoTear = true;
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDone, revealed, promptingSound]);

  return (
    // Absolute at the current scroll position, not fixed: iOS Safari 26 clips
    // fixed elements at the top of its floating toolbar, which cut off the
    // flying cards there. Scrolling is locked while the intro runs.
    <div
      className="absolute inset-x-0 h-lvh z-50 touch-none select-none overscroll-contain"
      style={{ top: pageTop }}
    >
      <Canvas
        flat
        dpr={[1, 2]}
        camera={{ fov: 40, position: [0, 0, 6] }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: `calc(100lvh + ${OVERSCAN_PX}px)`,
          touchAction: "none",
        }}
      >
        <Suspense fallback={null}>
          <IntroScene
            cards={cards}
            measure={measure}
            control={control}
            sounds={sounds}
            onLand={onLand}
            onDone={onDone}
            onProcessed={setProcessed}
            onReady={() => setReady(true)}
            onOpened={() => setOpened(true)}
          />
        </Suspense>
      </Canvas>
      <div
        className="pack-loading"
        data-ready={revealed}
        aria-hidden={revealed}
      >
        <div
          className="pack-loading-ring"
          role="progressbar"
          aria-label="Loading cards"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <svg
            className="pack-loading-meter"
            viewBox="0 0 100 100"
            aria-hidden="true"
          >
            <circle className="pack-loading-track" cx="50" cy="50" r="47.35" />
            <circle
              className="pack-loading-fill"
              cx="50"
              cy="50"
              r="47.35"
              pathLength={100}
              strokeDasharray={`${progress} 100`}
              visibility={progress > 0 ? "visible" : "hidden"}
            />
          </svg>
          {percent}%
        </div>
      </div>
      {revealed && (
        <div
          className="pointer-events-none absolute inset-x-0 z-1 flex justify-center transition-opacity duration-300 ease-out"
          style={{
            top: "calc(54lvh + min(25lvh, 51.5vw) + 3rem)",
            opacity: opened ? 0 : 1,
          }}
        >
          <a
            href="https://www.raycasimiro.com/?utm_source=team-pinas-holo-cards&utm_medium=intro"
            target="_blank"
            rel="noopener"
            className={`group flex items-center gap-2 text-sm text-white/60 no-underline transition-colors hover:text-white ${
              opened ? "" : "pointer-events-auto"
            }`}
          >
            <img
              src={`${import.meta.env.BASE_URL}raycasimiro.svg`}
              alt=""
              className="h-6 w-auto opacity-60 transition-opacity group-hover:opacity-100"
              draggable={false}
            />
            raycasimiro.com
          </a>
        </div>
      )}
      {promptingSound && (
        <div className="absolute inset-0 z-2 grid place-items-center p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sound-prompt-title"
            aria-describedby="sound-prompt-text"
            className="flex w-full min-w-70 max-w-140 flex-col rounded-[36px] bg-[#2e1065]/70 p-3 backdrop-blur-xl text-[#e6e0e9] sm:w-auto sm:max-w-sm"
          >
            <div className="px-3 pt-3">
              <h2
                id="sound-prompt-title"
                className="m-0 text-lg text-white leading-8 font-normal"
              >
                Turn on sound?
              </h2>
              <p
                id="sound-prompt-text"
                className="mt-2 mb-0 text-sm leading-5 tracking-[0.25px] text-[#cac4d0]"
              >
                Opening the pack is better with sound. Make sure your phone
                isn't on silent.
              </p>
            </div>
            <div className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => chooseSound(false)}
                className="h-12 flex-1 cursor-pointer rounded-full border-0 bg-white/10 px-4 text-sm leading-5 font-medium tracking-[0.1px] text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:bg-white/20"
              >
                Continue muted
              </button>
              <button
                type="button"
                onClick={() => chooseSound(true)}
                className="h-12 flex-1 cursor-pointer rounded-full border-0 bg-[#5ff2ee] px-4 text-sm leading-5 font-medium tracking-[0.1px] text-[#070811] transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5ff2ee] active:brightness-95"
              >
                Turn on sound
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface IntroSceneProps {
  cards: CardEntry[];
  measure: (id: string) => TileRect | null;
  control: RefObject<IntroControl>;
  sounds: Sounds;
  onLand: (id: string) => void;
  onDone: () => void;
  onProcessed: (steps: number) => void;
  onReady: () => void;
  onOpened: () => void;
}

interface FlyingCard {
  phase: "waiting" | "rising" | "flying" | "landed";
  startedAt: number;
  riseFrom: number;
  riseTo: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  scale: number;
  spin: number;
  spinVelocity: number;
  scaleVelocity: number;
}

interface Layout {
  viewHeight: number;
  packScale: number;
  baseY: number;
  pxPerUnit: number;
}

function IntroScene({
  cards,
  measure,
  control,
  sounds,
  onLand,
  onDone,
  onProcessed,
  onReady,
  onOpened,
}: IntroSceneProps) {
  const gl = useThree((state) => state.gl);
  const ready = useRef(false);
  const warmupFrames = useRef(-1);
  const onReadyRef = useRef(onReady);
  const onProcessedRef = useRef(onProcessed);
  const onOpenedRef = useRef(onOpened);
  useEffect(() => {
    onReadyRef.current = onReady;
    onProcessedRef.current = onProcessed;
    onOpenedRef.current = onOpened;
  }, [onReady, onProcessed, onOpened]);
  const { scene } = useGLTF(PACK_URL);
  const packArt = useTexture(PACK_ART_URL);
  const packShineMask = useTexture(PACK_SHINE_MASK_URL);
  const packFoilImage = useTexture(PACK_FOIL_URL);
  const packRef = useRef<THREE.Group>(null);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const textures = useRef<(THREE.Texture | null)[]>([]);
  const clock = useRef(0);
  const measureRef = useRef(measure);
  useEffect(() => {
    measureRef.current = measure;
  }, [measure]);
  const layout = useRef<Layout | null>(null);
  const finished = useRef({ allLandedAt: -1, done: false });
  const hitRef = useRef<THREE.Mesh>(null);
  const stripRig = useMemo(() => {
    const rig = scene.getObjectByName("TearRig");
    return rig
      ? {
          rig,
          rest: restPoseOf(rig),
          position: new THREE.Vector3(),
          quaternion: new THREE.Quaternion(),
        }
      : null;
  }, [scene]);

  useEffect(() => {
    if (stripRig) {
      stripRig.rig.position.copy(stripRig.rest.position);
      stripRig.rig.quaternion.copy(stripRig.rest.quaternion);
      stripRig.rig.visible = true;
    }
  }, [stripRig]);

  const stripBones = useMemo(() => {
    const bones: { bone: THREE.Object3D; rest: THREE.Quaternion }[] = [];

    for (let i = 0; i < STRIP_BONES; i += 1) {
      const bone = scene.getObjectByName(`Tear_${i}`);

      if (bone) {
        bones.push({ bone, rest: restPoseOf(bone).quaternion });
      }
    }

    return bones;
  }, [scene]);
  const turns = useMemo(
    () => ({
      fold: new THREE.Quaternion(),
      twist: new THREE.Quaternion(),
      lift: new THREE.Quaternion(),
    }),
    [],
  );
  const tear = useRef({
    stage: "sealed" as "sealed" | "peeling" | "detached",
    detachedAt: 0,
    dragging: false,
    pointerId: -1,
    lastX: 0,
    startX: 0,
    snapPx: 1,
    pull: 0,
    peelStartX: 0,
    peelPx: 1,
    peel: 0,
    torn: 0,
    tension: 0,
    tensionVelocity: 0,
    sway: 1,
    touched: false,
    crinkled: false,
    peelDone: false,
    opened: false,
    openedAt: 0,
    openY: 0,
  });
  const flying = useRef<FlyingCard[]>(
    cards.map(() => ({
      phase: "waiting",
      startedAt: 0,
      riseFrom: 0,
      riseTo: 0,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      scale: 1,
      spin: 0,
      spinVelocity: 0,
      scaleVelocity: 0,
    })),
  );

  const cardGeometry = useMemo(
    () => new THREE.PlaneGeometry(CARD_WIDTH, CARD_HEIGHT),
    [],
  );

  const materials = useMemo(() => {
    const art = packArt.clone();
    art.colorSpace = THREE.SRGBColorSpace;
    art.flipY = false;
    art.anisotropy = gl.capabilities.getMaxAnisotropy();
    art.needsUpdate = true;

    const shine = packShineMask.clone();
    shine.colorSpace = THREE.NoColorSpace;
    shine.flipY = false;
    shine.needsUpdate = true;

    const foilImage = packFoilImage.clone();
    foilImage.colorSpace = THREE.SRGBColorSpace;
    foilImage.anisotropy = gl.capabilities.getMaxAnisotropy();
    foilImage.needsUpdate = true;

    const front = makePackMaterial(foilImage, art, shine);
    front.name = PACK_ART_MATERIAL;

    return {
      art,
      shine,
      foilImage,
      front,
      foil: makePackMaterial(foilImage, null),
      strip: makePackMaterial(foilImage, null),
    };
  }, [packArt, packShineMask, packFoilImage, gl]);

  const guideMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uColor: { value: GUIDE_COLOR },
          uSweepTime: { value: GUIDE_SWEEP_TIME },
        },
        vertexShader: GUIDE_VERTEX,
        fragmentShader: GUIDE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  useEffect(() => () => guideMaterial.dispose(), [guideMaterial]);

  const burst = useMemo(() => createPackBurst(GUIDE_DEPTH / BURST_SCALE), []);
  useEffect(() => () => burst.dispose(), [burst]);

  useEffect(() => {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) {
        return;
      }

      if (object.name === "Pack_Top") {
        object.material = materials.strip;
        object.frustumCulled = false;
      } else if (
        (object.material as THREE.Material).name === PACK_ART_MATERIAL
      ) {
        object.material = materials.front;
      } else {
        object.material = materials.foil;
      }
    });

    return () => {
      materials.art.dispose();
      materials.shine.dispose();
      materials.foilImage.dispose();
      materials.front.dispose();
      materials.foil.dispose();
      materials.strip.dispose();
    };
  }, [scene, materials]);

  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);

  useEffect(() => {
    let cancelled = false;
    const made: THREE.Texture[] = [];

    const packWidthPx = Math.min(
      window.innerWidth * PACK_MAX_SHARE_OF_VIEW_WIDTH,
      ((window.innerHeight * PACK_SHARE_OF_VIEW_HEIGHT) / PACK_HEIGHT) *
        PACK_WIDTH,
    );
    const packSizedCardPx = packWidthPx * CARD_WIDTH_IN_PACK_WIDTHS;

    const cardTextures = cards.map((card) => {
      const box = measureRef.current(card.id);
      const widthPx =
        Math.max(box?.width ?? 400, packSizedCardPx) *
        Math.min(window.devicePixelRatio, 2);

      return makeCardTexture(card, widthPx);
    });

    let built = 0;
    const step = () => {
      built += 1;
      if (!cancelled) {
        onProcessedRef.current(built);
      }
    };
    for (const cardTexture of cardTextures) {
      cardTexture.then(step, step);
    }

    Promise.allSettled(cardTextures).then((results) => {
      if (cancelled) {
        for (const result of results) {
          if (result.status === "fulfilled") {
            result.value.dispose();
          }
        }
        return;
      }

      gl.initTexture(materials.art);
      gl.initTexture(materials.shine);
      gl.initTexture(materials.foilImage);

      cards.forEach((_, index) => {
        const result = results[index];
        const mesh = meshes.current[index];

        if (result.status !== "fulfilled") {
          return;
        }

        const texture = result.value;
        gl.initTexture(texture);
        made.push(texture);
        textures.current[index] = texture;

        if (mesh) {
          const material = mesh.material as THREE.MeshBasicMaterial;
          material.map = texture;
          material.needsUpdate = true;
        }
      });

      warmupFrames.current = WARMUP_FRAMES;
    });

    return () => {
      cancelled = true;
      for (const texture of made) {
        texture.dispose();
      }
    };
  }, [cards, gl, materials]);

  useEffect(() => {
    const state = tear.current;

    const onMove = (event: PointerEvent) => {
      if (!state.dragging || event.pointerId !== state.pointerId) {
        return;
      }

      state.lastX = event.clientX;

      if (state.stage === "sealed") {
        state.pull = THREE.MathUtils.clamp(
          (event.clientX - state.startX) / state.snapPx,
          0,
          1,
        );
      } else if (state.stage === "peeling") {
        state.peel = Math.max(
          state.peel,
          THREE.MathUtils.clamp(
            (event.clientX - state.peelStartX) / state.peelPx,
            0,
            1,
          ),
        );
      }
    };

    const onUp = (event: PointerEvent) => {
      if (!state.dragging || event.pointerId !== state.pointerId) {
        return;
      }

      state.dragging = false;
      state.pull = 0;
      gl.domElement.style.cursor = "";
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      gl.domElement.style.cursor = "";
    };
  }, [gl]);

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    const state = tear.current;
    const view = layout.current;

    if (
      !ready.current ||
      state.stage === "detached" ||
      state.dragging ||
      !view
    ) {
      return;
    }

    event.stopPropagation();
    const x = event.nativeEvent.clientX;
    const packPx = PACK_WIDTH * view.packScale * view.pxPerUnit;
    state.dragging = true;
    state.touched = true;
    state.pointerId = event.pointerId;
    state.lastX = x;
    state.snapPx = Math.max(60, packPx * SNAP_SWIPE);
    state.peelPx = Math.max(80, packPx * PEEL_SWIPE);

    if (state.stage === "sealed") {
      state.startX = x;
      state.pull = 0;
    } else {
      state.peelStartX = x - state.peel * state.peelPx;
    }
    gl.domElement.style.cursor = "grabbing";
  };

  useFrame((frameState, rawDelta) => {
    const delta = frameDelta(rawDelta);
    clock.current += delta;
    const now = clock.current;

    const camera = frameState.camera as THREE.PerspectiveCamera;
    // Frame the 100lvh area and let the overscan extend the picture below it.
    const size = {
      width: frameState.size.width,
      height: Math.max(frameState.size.height - OVERSCAN_PX, 1),
    };
    const overscan = frameState.size.height / size.height;
    const aspect = size.width / size.height;
    if (
      camera.aspect !== aspect ||
      camera.view?.fullHeight !== size.height ||
      camera.view?.height !== frameState.size.height
    ) {
      camera.aspect = aspect;
      camera.setViewOffset(
        size.width,
        size.height,
        0,
        0,
        size.width,
        frameState.size.height,
      );
      camera.updateProjectionMatrix();
    }
    camera.position.z = cardCameraDistance(camera.fov, camera.aspect);
    const viewHeight =
      2 *
      camera.position.z *
      Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const viewWidth = viewHeight * camera.aspect;
    const packScale = Math.min(
      (viewHeight * PACK_SHARE_OF_VIEW_HEIGHT) / PACK_HEIGHT,
      (viewWidth * PACK_MAX_SHARE_OF_VIEW_WIDTH) / PACK_WIDTH,
    );
    const view: Layout = {
      viewHeight,
      packScale,
      baseY: -viewHeight * 0.04,
      pxPerUnit: size.height / viewHeight,
    };
    layout.current = view;

    const pack = packRef.current;

    if (!pack) {
      return;
    }

    pack.scale.setScalar(packScale);

    const state = tear.current;

    const auto = control.current?.autoTear && !state.dragging;

    if (state.stage === "sealed") {
      if (state.pull >= CRINKLE_START && !state.crinkled) {
        state.crinkled = true;
        playSound(sounds.crinkle);
      } else if (state.pull === 0 && !state.dragging) {
        state.crinkled = false;
      }

      if (auto) {
        state.touched = true;
        state.pull = Math.min(state.pull + delta / 0.35, 1);
      }

      if (state.pull >= 1) {
        state.stage = "peeling";
        state.peel = 0;
        state.peelStartX = state.lastX;
        state.tensionVelocity -= SNAP_RECOIL;
        sounds.crinkle.pause();
        playSound(sounds.rip);
      }
    }

    if (state.stage === "peeling") {
      if (auto) {
        state.peel = Math.min(state.peel + delta / 0.5, 1);
      }
      if (state.peel >= PEEL_COMPLETE && !state.peelDone) {
        state.peelDone = true;
        playSound(sounds.ripEnd);
      }
      if (state.peelDone) {
        state.peel = 1;
      }

      const tornTarget = TORN_START + state.peel * (1 - TORN_START);
      state.torn = THREE.MathUtils.damp(
        state.torn,
        tornTarget,
        PEEL_FOLLOW,
        delta,
      );

      if (state.peel === 1 && state.torn > 0.995) {
        state.torn = 1;
        state.stage = "detached";
        state.detachedAt = now;
        onOpenedRef.current();
        playSound(sounds.burst);
        state.dragging = false;
        gl.domElement.style.cursor = "";
        if (stripRig) {
          stripRig.position.copy(stripRig.rig.position);
          stripRig.quaternion.copy(stripRig.rig.quaternion);
        }
      }
    }

    poseStrip(stripBones, state.torn, turns);

    const guide = guideMaterial.uniforms;
    guide.uTime.value = now;
    guide.uOpacity.value = THREE.MathUtils.damp(
      guide.uOpacity.value,
      state.peelDone ? 0 : 1,
      GUIDE_FADE,
      delta,
    );

    const hit = hitRef.current;
    if (hit) {
      const peeling = state.stage !== "sealed";
      hit.scale.y = peeling ? 2.2 : 1;
      hit.position.y = CUT_Y + (peeling ? 0.15 : 0.01);
    }

    const tensionTarget =
      state.stage === "sealed" ? 1 - (1 - state.pull) ** 2 : 0;
    const step = Math.min(delta, 1 / 120);
    for (let left = delta; left > 1e-6; left -= step) {
      const dt = Math.min(step, left);
      state.tensionVelocity +=
        (TENSION_STIFFNESS * (tensionTarget - state.tension) -
          TENSION_DAMPING * state.tensionVelocity) *
        dt;
      state.tension += state.tensionVelocity * dt;
    }

    state.sway = THREE.MathUtils.damp(
      state.sway,
      state.touched ? 0.2 : 1,
      4,
      delta,
    );
    const floatY =
      view.baseY + Math.sin(now * 1.3) * 0.012 * packScale * state.sway;

    if (
      state.stage === "detached" &&
      !state.opened &&
      now - state.detachedAt >= OPEN_AFTER_DETACH
    ) {
      state.opened = true;
      state.openedAt = now;
      state.openY = floatY;
    }

    const tension = state.tension;
    pack.position.x = tension * PULL_SHIFT * PACK_WIDTH * packScale;
    pack.rotation.z = -tension * PULL_ROLL;

    if (!state.opened) {
      pack.position.y = floatY + tension * 0.01 * packScale;
      pack.rotation.x = Math.sin(now * 0.6) * 0.05 * state.sway - 0.03;
      pack.rotation.y =
        Math.sin(now * 0.8) * 0.16 * state.sway + tension * PULL_TURN;
    } else {
      const sinceOpen = now - state.openedAt;
      const travel = state.openY + CUT_Y * packScale + viewHeight / 2 + 0.1;
      const drop = easeInCubic(
        THREE.MathUtils.clamp(
          (sinceOpen - PACK_DROP_DELAY) / PACK_DROP_TIME,
          0,
          1,
        ),
      );
      pack.position.y = state.openY - drop * travel;
      pack.rotation.x = THREE.MathUtils.damp(pack.rotation.x, 0.12, 4, delta);
      pack.rotation.y = THREE.MathUtils.damp(pack.rotation.y, 0, 4, delta);

      const opacity =
        1 -
        THREE.MathUtils.smoothstep(sinceOpen, PACK_FADE_START, PACK_FADE_END);
      setOpacity(materials.front, opacity);
      setOpacity(materials.foil, opacity);
      pack.visible = opacity > 0;
    }

    if (!state.opened) {
      pack.updateMatrix();
      burst.placeFree(burstFree.copy(pack.matrix).multiply(BURST_ON_OPENING));
    }
    burst.update(
      state.stage === "detached" ? now - state.detachedAt : -1,
      now,
      state.opened
        ? 1 -
            THREE.MathUtils.smoothstep(
              now - state.openedAt,
              BURST_FADE_START,
              BURST_FADE_END,
            )
        : 1,
      (frameState.gl.getDrawingBufferSize(drawingBuffer).y /
        overscan /
        (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))) *
        BURST_SCALE *
        packScale,
    );

    let stripOpacity = 1;
    if (state.stage === "detached" && stripRig) {
      const { rig, position, quaternion } = stripRig;
      const fall = Math.min((now - state.detachedAt) / STRIP_FALL_TIME, 1);
      const packDrop = state.opened
        ? (state.openY - pack.position.y) / packScale
        : 0;
      rig.position.set(
        position.x + STRIP_FLUTTER_DRIFT * Math.sin(fall * Math.PI * 1.6),
        position.y + packDrop - STRIP_FALL_DROP * driftFall(fall),
        position.z + STRIP_FALL_FORWARD * easeOutCubic(fall),
      );
      rig.quaternion.copy(quaternion);
      rig.rotateX(STRIP_FALL_TIP * easeOutCubic(fall));
      rig.rotateZ(STRIP_FLUTTER * Math.sin(fall * Math.PI * 2.2) * fall);
      stripOpacity = 1 - THREE.MathUtils.smoothstep(fall, 0.45, 1);
      rig.visible = stripOpacity > 0;
    }
    setOpacity(materials.strip, stripOpacity);

    const mouthY = pack.position.y + CUT_Y * packScale;
    mouthClip.constant = -mouthY;
    const settleDistance = viewHeight * 0.0015;
    const settleSpeed = viewHeight * 0.05;
    let landedCount = 0;

    cards.forEach((card, index) => {
      const mesh = meshes.current[index];
      const fly = flying.current[index];

      if (!mesh || !fly) {
        return;
      }

      const texture = textures.current[index];
      const material = mesh.material as THREE.MeshBasicMaterial;

      const box = measureRef.current(card.id);
      const target = box ? tileToWorld(camera, size, box) : null;

      if (fly.phase === "waiting") {
        const due =
          state.opened &&
          now - state.openedAt >= LAUNCH_DELAY + index * LAUNCH_GAP;
        const previous = flying.current[index - 1];
        const inOrder = !previous || previous.phase !== "waiting";

        if (due && inOrder) {
          if (index === 0) {
            playSound(sounds.flyout);
          }
          if (!target || !texture) {
            fly.phase = "landed";
            onLand(card.id);
          } else {
            const packSizedScale =
              (PACK_WIDTH * packScale * CARD_WIDTH_IN_PACK_WIDTHS) / CARD_WIDTH;
            const halfHeight = (packSizedScale * CARD_HEIGHT) / 2;
            fly.phase = "rising";
            fly.startedAt = now;
            fly.riseFrom = mouthY - halfHeight - 0.01 * packScale;
            fly.riseTo = mouthY + halfHeight + 0.02 * packScale;
            fly.position.set(pack.position.x, fly.riseFrom, 0);
            fly.velocity.set(0, 0, 0);
            fly.scale = packSizedScale;
            fly.scaleVelocity = 0;
            fly.spin = 0;
            fly.spinVelocity = 0;
            mesh.visible = true;
            material.depthTest = true;
            material.clippingPlanes = [mouthClip];
            material.needsUpdate = true;
          }
        }
      }

      if (fly.phase === "rising") {
        const u = Math.min((now - fly.startedAt) / RISE_TIME, 1);
        const previousY = fly.position.y;
        fly.position.y =
          fly.riseFrom + (fly.riseTo - fly.riseFrom) * easeOutCubic(u);
        fly.velocity.y = delta > 0 ? (fly.position.y - previousY) / delta : 0;

        if (u >= 1) {
          fly.phase = "flying";
          fly.velocity.x = (Math.random() - 0.5) * viewHeight * 0.6;
          fly.spinVelocity = (Math.random() - 0.5) * 8;
          material.depthTest = false;
          material.clippingPlanes = null;
          material.needsUpdate = true;
        }
      }

      if (fly.phase === "flying" && target) {
        const step = Math.min(delta, 1 / 60);
        for (let left = delta; left > 1e-6; left -= step) {
          const dt = Math.min(step, left);
          fly.velocity.x +=
            (STIFFNESS * (target.x - fly.position.x) -
              DAMPING * fly.velocity.x) *
            dt;
          fly.velocity.y +=
            (STIFFNESS * (target.y - fly.position.y) -
              DAMPING * fly.velocity.y) *
            dt;
          fly.position.x += fly.velocity.x * dt;
          fly.position.y += fly.velocity.y * dt;

          fly.scaleVelocity +=
            (STIFFNESS * (target.scale - fly.scale) -
              DAMPING * fly.scaleVelocity) *
            dt;
          fly.scale += fly.scaleVelocity * dt;

          fly.spinVelocity +=
            (STIFFNESS * -fly.spin - DAMPING * fly.spinVelocity) * dt;
          fly.spin += fly.spinVelocity * dt;
        }

        const settled =
          Math.hypot(target.x - fly.position.x, target.y - fly.position.y) <
            settleDistance &&
          Math.hypot(fly.velocity.x, fly.velocity.y) < settleSpeed &&
          Math.abs(target.scale - fly.scale) < target.scale * 0.003 &&
          Math.abs(fly.spin) < 0.003;

        if (settled) {
          fly.phase = "landed";
          onLand(card.id);
        }
      }

      if (fly.phase === "landed") {
        landedCount += 1;

        if (target) {
          fly.position.set(target.x, target.y, 0);
          fly.scale = target.scale;
        }
        fly.velocity.set(0, 0, 0);
        fly.spin = 0;
      }

      if (fly.phase !== "waiting") {
        const perSecond = 1 / viewHeight;
        mesh.position.copy(fly.position);
        mesh.scale.setScalar(fly.scale);
        mesh.rotation.set(
          -MAX_TILT * Math.tanh((fly.velocity.y * perSecond) / TILT_SPEED),
          MAX_TILT * Math.tanh((fly.velocity.x * perSecond) / TILT_SPEED),
          fly.spin,
        );
        if (fly.phase === "rising") {
          mesh.rotation.set(0, 0, 0);
        }
      }
    });

    if (warmupFrames.current > 0) {
      const clipped = warmupFrames.current === 2;
      for (const mesh of meshes.current) {
        if (!mesh) {
          continue;
        }
        const material = mesh.material as THREE.MeshBasicMaterial;
        mesh.visible = true;
        material.clippingPlanes = clipped ? [mouthClip] : null;
        material.needsUpdate = true;
      }
      warmupFrames.current -= 1;
      onProcessedRef.current(
        cards.length + WARMUP_FRAMES - warmupFrames.current,
      );
    } else if (warmupFrames.current === 0) {
      for (const mesh of meshes.current) {
        if (mesh) {
          mesh.visible = false;
        }
      }
      warmupFrames.current = -1;
      ready.current = true;
      onReadyRef.current();
    }

    const done = finished.current;
    if (landedCount === cards.length && !pack.visible && !done.done) {
      if (done.allLandedAt < 0) {
        done.allLandedAt = now;
      } else if (now - done.allLandedAt > 0.05) {
        done.done = true;
        onDone();
      }
    }
  });

  return (
    <>
      <Environment resolution={128}>
        <Lightformer
          intensity={2.2}
          position={[0, 4, 3]}
          scale={[8, 2, 1]}
          color="#ffffff"
        />
        <Lightformer
          intensity={1.4}
          position={[-4, 0, 2]}
          rotation-y={Math.PI / 2}
          scale={[6, 3, 1]}
          color="#ff9be8"
        />
        <Lightformer
          intensity={1.4}
          position={[4, -1, 2]}
          rotation-y={-Math.PI / 2}
          scale={[6, 3, 1]}
          color="#8fb4ff"
        />
      </Environment>
      <ambientLight intensity={0.4} />

      <primitive object={burst.free} />
      <group ref={packRef}>
        <primitive object={scene} />
        <primitive
          object={burst.group}
          position={[0, CUT_Y, 0]}
          scale={BURST_SCALE}
        />
        <mesh
          position={[0, CUT_Y, GUIDE_DEPTH]}
          material={guideMaterial}
          renderOrder={1}
          raycast={() => null}
        >
          <planeGeometry args={[PACK_WIDTH, GUIDE_HEIGHT]} />
        </mesh>
        <mesh
          ref={hitRef}
          position={[0, CUT_Y + 0.01, 0.06]}
          onPointerDown={onPointerDown}
          onPointerOver={() => {
            if (
              ready.current &&
              tear.current.stage !== "detached" &&
              !tear.current.dragging
            ) {
              gl.domElement.style.cursor = "grab";
            }
          }}
          onPointerOut={() => {
            if (!tear.current.dragging) {
              gl.domElement.style.cursor = "";
            }
          }}
        >
          <planeGeometry args={[0.9, 0.28]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>

      {cards.map((card, index) => (
        <mesh
          key={card.id}
          ref={(mesh) => {
            meshes.current[index] = mesh;
          }}
          geometry={cardGeometry}
          visible={false}
          renderOrder={index + 1}
          frustumCulled={false}
        >
          <meshBasicMaterial
            transparent
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}
    </>
  );
}

function poseStrip(
  bones: { bone: THREE.Object3D; rest: THREE.Quaternion }[],
  torn: number,
  turns: {
    fold: THREE.Quaternion;
    twist: THREE.Quaternion;
    lift: THREE.Quaternion;
  },
) {
  const crease = (1 - torn) * STRIP_BONES;
  const last = STRIP_BONES - 1;

  bones.forEach(({ bone, rest }, index) => {
    let weight = 0;

    if (crease >= last) {
      weight = index === last ? STRIP_BONES - crease : 0;
    } else {
      const below = Math.floor(crease);
      const between = crease - below;
      if (index === below) {
        weight = 1 - between;
      } else if (index === below + 1) {
        weight = between;
      }
    }

    turns.fold.setFromAxisAngle(AXIS_Z, STRIP_FOLD * weight);
    turns.twist.setFromAxisAngle(AXIS_Y, STRIP_TWIST * weight);
    turns.lift.setFromAxisAngle(AXIS_X, STRIP_LIFT * weight);
    bone.quaternion
      .copy(rest)
      .multiply(turns.fold)
      .multiply(turns.twist)
      .multiply(turns.lift);
  });
}

const GUIDE_VERTEX = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GUIDE_FRAGMENT = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform float uSweepTime;
  varying vec2 vUv;

  void main() {
    float across = (vUv.y - 0.5) * 2.0;
    float core = exp(-pow(across / 0.1, 2.0));
    float halo = exp(-pow(across / 0.45, 2.0));

    float cycle = fract(uTime / uSweepTime) / 0.7;
    float head = mix(-0.15, 1.15, cycle);
    float pulse = exp(-pow((vUv.x - head) / 0.05, 2.0));
    float tail = smoothstep(head - 0.4, head, vUv.x) * (1.0 - smoothstep(head - 0.01, head + 0.04, vUv.x));
    float sweeping = step(cycle, 1.0);

    float breathe = 0.75 + 0.25 * sin(uTime * 2.4);
    float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);

    float glow = (core * 0.9 + halo * 0.25) * breathe;
    glow += (core * 1.6 + halo * 0.9) * (pulse + tail * 0.45) * sweeping;
    glow *= ends * uOpacity;

    gl_FragColor = vec4(uColor * glow, glow);
    #include <colorspace_fragment>
  }
`;

interface RestPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

function restPoseOf(object: THREE.Object3D): RestPose {
  object.userData.restPose ??= {
    position: object.position.clone(),
    quaternion: object.quaternion.clone(),
  };
  return object.userData.restPose as RestPose;
}

function playSound(audio: HTMLAudioElement) {
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function setOpacity(material: THREE.Material, opacity: number) {
  const transparent = opacity < 1;

  if (material.transparent !== transparent) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
  material.opacity = opacity;
}

function easeInCubic(t: number) {
  return t * t * t;
}

function driftFall(t: number) {
  const c = STRIP_FALL_DRAG;
  const distance = (u: number) => u - c * (1 - Math.exp(-u / c));
  return distance(t) / distance(1);
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3;
}

const images = new Map<string, Promise<HTMLImageElement>>();

function loadImage(src: string) {
  const cached = images.get(src);
  if (cached) {
    return cached;
  }

  const image = new Image();
  image.decoding = "async";
  image.src = src;
  const loaded = image.decode().then(() => image);
  const done = () => markFileDone(src);
  loaded.then(done, done);
  images.set(src, loaded);

  return loaded;
}

async function makeCardTexture(card: CardEntry, widthPx: number) {
  const [photo, frame] = await Promise.all([
    loadImage(card.preview ?? card.texture),
    loadImage(card.frame),
  ]);

  const width = Math.round(THREE.MathUtils.clamp(widthPx, 256, 1000));
  const height = Math.round((width * CARD_HEIGHT) / CARD_WIDTH);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No 2D context");
  }

  context.beginPath();
  context.roundRect(0, 0, width, height, width * 0.05);
  context.clip();
  context.fillStyle = "#22292b";
  context.fillRect(0, 0, width, height);

  const cover = Math.max(
    width / photo.naturalWidth,
    height / photo.naturalHeight,
  );
  const photoWidth = photo.naturalWidth * cover;
  const photoHeight = photo.naturalHeight * cover;
  context.drawImage(
    photo,
    (width - photoWidth) / 2,
    (height - photoHeight) / 2,
    photoWidth,
    photoHeight,
  );
  context.drawImage(frame, 0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  return texture;
}

const PACK_FOIL_GLSL = `
  #define PACK_INK_METALNESS 0.05
  #define PACK_INK_IRIDESCENCE_CUT 0.75
  #define PACK_INK_GLOW 0.45
  #define PACK_SHINE_METALNESS 0.9
  #define PACK_SHINE_ROUGHNESS 0.2
  #define PACK_SHINE_IRIDESCENCE 1.0
  #define PACK_SHINE_GLOW 0.55
  #define PACK_SHINE_GLINT 1.4
  #define PACK_SHINE_SHEEN 0.25

  #ifdef USE_PACK_SHINE
    uniform sampler2D packShineMask;
  #endif

  uniform sampler2D packFoilMap;
  uniform vec2 packFoilFit;

  varying vec3 vPackPosition;

  vec3 packFoil() {
    float u = 0.5 + vPackPosition.x / 0.51;
    float v = 1.0 - (0.3442 - vPackPosition.y) / 0.734;
    vec2 uv = vec2(packFoilFit.y + u * packFoilFit.x, v);
    return texture2D(packFoilMap, clamp(uv, 0.0, 1.0)).rgb;
  }
`;

function makePackMaterial(
  foilImage: THREE.Texture,
  map: THREE.Texture | null,
  shineMask: THREE.Texture | null = null,
) {
  const image = foilImage.image as { width: number; height: number };
  const share = Math.min(1, 0.51 / 0.734 / (image.width / image.height));
  const foilFit = new THREE.Vector2(share, (1 - share) / 2);

  const material = new THREE.MeshPhysicalMaterial({
    map,
    metalness: 0.55,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    iridescence: 0.6,
    side: THREE.DoubleSide,
  });

  if (shineMask) {
    material.defines = { USE_PACK_SHINE: "" };
  }

  material.onBeforeCompile = (shader) => {
    shader.uniforms.packShineMask = { value: shineMask };
    shader.uniforms.packFoilMap = { value: foilImage };
    shader.uniforms.packFoilFit = { value: foilFit };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vPackPosition;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPackPosition = position;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${PACK_FOIL_GLSL}`)
      .replace(
        "#include <map_fragment>",
        `
          vec3 packColor = packFoil();
          float packInk = 0.0;
          vec3 packInkColor = vec3(0.0);
          float packShine = 0.0;
          #ifdef USE_MAP
            vec4 packArt = texture2D(map, vMapUv);
            packColor = mix(packColor, packArt.rgb, packArt.a);
            packInk = packArt.a;
            packInkColor = packArt.rgb * packArt.a;
            #ifdef USE_PACK_SHINE
              packShine = texture2D(packShineMask, vMapUv).r * packInk;
            #endif
          #endif
          diffuseColor.rgb *= packColor;
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, PACK_SHINE_ROUGHNESS, packShine);
        `,
      )
      .replace(
        "#include <metalnessmap_fragment>",
        `
          #include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, PACK_INK_METALNESS, packInk);
          metalnessFactor = mix(metalnessFactor, PACK_SHINE_METALNESS, packShine);
        `,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `
          #include <emissivemap_fragment>
          totalEmissiveRadiance +=
            packInkColor * mix(PACK_INK_GLOW, PACK_SHINE_GLOW, packShine);
          #ifdef USE_PACK_SHINE
            float packBand =
              vPackPosition.x * 1.6 + vPackPosition.y * 0.9 + normal.x * 4.0;
            float packGlint =
              pow(0.5 + 0.5 * cos(packBand * 6.2832 * 1.2), 24.0);
            float packSheen =
              pow(0.5 + 0.5 * cos(packBand * 6.2832 * 0.5), 4.0);
            totalEmissiveRadiance += packShine * (
              PACK_SHINE_GLINT * packGlint + PACK_SHINE_SHEEN * packSheen
            ) * mix(vec3(1.0), packInkColor + 0.5, 0.35);
          #endif
        `,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `
          #include <lights_physical_fragment>
          #ifdef USE_IRIDESCENCE
            material.iridescence *=
              1.0 - PACK_INK_IRIDESCENCE_CUT * packInk * (1.0 - packShine);
            material.iridescence = mix(
              material.iridescence,
              PACK_SHINE_IRIDESCENCE,
              packShine
            );
          #endif
        `,
      );
  };

  return material;
}
