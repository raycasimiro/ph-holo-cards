import type { RootState } from "@react-three/fiber";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { usePinch } from "@use-gesture/react";
import * as easing from "maath/easing";
import type { ReactNode, RefObject, SyntheticEvent } from "react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  CARD_DEFAULTS,
  CARD_HEIGHT,
  NO_MASK,
  cardCameraDistance,
  frameDelta,
} from "./cardMetrics";
import { prepareFrameTextures, preparePhotoTextures } from "./cardTextures";
import { Card } from "./TradingCard";

// Three masked layers: a soft white overlay highlight, a color-dodge rainbow
// that tints light and mid tones, and a weak screen rainbow for dark areas
// (dodge leaves black untouched). They have to be siblings: the mask isolates
// anything inside a span from the image underneath.
// A tile's photo and frame stay hidden over the placeholder until both have
// finished (or failed), then fade in together, so a slow connection never
// shows a half-built card. Tracked on the DOM rather than in state so image
// loads don't re-render the gallery.
const TILE_IMAGE_COUNT = 2;

function markTileImageDone(event: SyntheticEvent<HTMLImageElement>) {
  const tile = event.currentTarget.parentElement;

  if (!tile) {
    return;
  }

  const done = Number(tile.dataset.imagesDone ?? 0) + 1;
  tile.dataset.imagesDone = String(done);

  if (done >= TILE_IMAGE_COUNT) {
    tile.dataset.loaded = "true";
  }
}

function CardShine({ mask }: { mask: string }) {
  const style = {
    maskImage: `url(${mask})`,
    WebkitMaskImage: `url(${mask})`,
  };

  return (
    <>
      <span aria-hidden="true" className="card-shine" style={style} />
      <span
        aria-hidden="true"
        className="card-shine card-shine-rainbow card-shine-dodge"
        style={style}
      />
      <span
        aria-hidden="true"
        className="card-shine card-shine-rainbow card-shine-screen"
        style={style}
      />
    </>
  );
}

export interface CardStat {
  value: string;
  suffix?: string;
  label: string;
}

export interface CardMedal {
  count: number;
  type: "Gold" | "Silver" | "Bronze";
  event: string;
}

export interface CardEntry {
  id: string;
  name?: string;
  preview?: string;
  src: string;
  texture: string;
  mask?: string;
  frame: string;
  frameMask?: string;
  relief?: number;
  overscan?: number;
  holo?: number;
  frameHolo?: number;
  glareStrength?: number;
  glareSpread?: number;
  foilBandPeriod?: number;
  foilBandContrast?: number;
  maxTilt?: number;
  stats?: CardStat[];
  medals?: CardMedal[];
  info?: string;
  photoCredit?: string;
}

const LOREM_STATS: CardStat[] = [
  { value: "62", label: "Lorem ipsum" },
  { value: "18", label: "Dolor sit" },
  { value: "3", label: "Amet" },
];

const LOREM_INFO =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";

function Medal({ medal }: { medal: CardMedal }) {
  return (
    <div
      className="py-[0.4rem] first:pt-0 data-[type=gold]:[--dot-color:#f5c518] data-[type=silver]:[--dot-color:#c8ced5] data-[type=bronze]:[--dot-color:#c17d3f]"
      data-type={medal.type.toLowerCase()}
    >
      <div className="flex items-center gap-3">
        <span
          className="w-[0.7rem] h-[0.7rem] rounded-full bg-[radial-gradient(circle_at_32%_30%,color-mix(in_oklab,var(--dot-color,#c8ced5),white_55%)_0%,var(--dot-color,#c8ced5)_65%,color-mix(in_oklab,var(--dot-color,#c8ced5),black_35%)_100%)] shadow-[0_0_10px_color-mix(in_oklab,var(--dot-color,#c8ced5),transparent_55%)]"
          aria-hidden="true"
        />
        <span className="flex items-baseline gap-[0.25em] text-sm font-semibold text-white/95 whitespace-nowrap">
          {medal.count} {medal.type}
        </span>
      </div>
      <div className="pl-[1.45rem] text-white/60 text-xs mt-1">
        {medal.event}
      </div>
    </div>
  );
}

function medalYear(medal: CardMedal) {
  const match = medal.event.match(/\b(\d{4})\b(?!.*\b\d{4}\b)/);
  return match ? Number(match[1]) : 0;
}

function MedalHighlights({ medals }: { medals: CardMedal[] }) {
  if (medals.length === 0) {
    return null;
  }

  // Most recent first; medals from the same year keep their listed order.
  const sorted = [...medals].sort((a, b) => medalYear(b) - medalYear(a));

  return (
    <div>
      <h3 className="mt-0 mb-[1.2rem] text-xs font-bold tracking-[0.12em] uppercase text-white/90">
        Medal Highlights
      </h3>
      <div className="flex flex-col">
        {sorted.map((medal, index) => (
          <Medal key={`${medal.event}-${index}`} medal={medal} />
        ))}
      </div>
    </div>
  );
}

interface CardGalleryProps {
  cards: CardEntry[];
  flightSmoothing?: number;
  /** Maximum lean, in degrees, while a card flies to and from its tile. */
  flightTilt?: number;
  className?: string;
}

interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FlightProps {
  rect: TileRect;
  toRef?: RefObject<HTMLElement | null>;
  smoothing: number;
  open: boolean;
  launched: boolean;
  tilt: number;
  onClosed: () => void;
  children: ReactNode;
}

// Loads a card's files and uploads its textures to the GPU while the canvas
// is paused, so opening it later doesn't stall on the upload. The loader
// cache hands the Card the same texture objects, already uploaded.
function Warm({ card }: { card: CardEntry }) {
  const gl = useThree((state) => state.gl);
  useLoader(GLTFLoader, card.src);
  const [colorMap, maskMap] = useLoader(THREE.TextureLoader, [
    card.texture,
    card.mask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];
  const [frameMap, frameMaskMap] = useLoader(THREE.TextureLoader, [
    card.frame,
    card.frameMask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];

  useLayoutEffect(() => {
    const maxAnisotropy = gl.capabilities.getMaxAnisotropy();

    preparePhotoTextures(colorMap, maskMap, maxAnisotropy);
    prepareFrameTextures(frameMap, frameMaskMap, maxAnisotropy);

    for (const texture of [colorMap, maskMap, frameMap, frameMaskMap]) {
      gl.initTexture(texture);
    }
  }, [gl, colorMap, maskMap, frameMap, frameMaskMap]);

  return null;
}

// On-screen speed, in view heights per second, at which the flight tilt
// reaches about three quarters of its maximum angle.
const FLIGHT_TILT_SPEED = 3;

function Flight({
  rect,
  toRef,
  smoothing,
  open,
  launched,
  tilt,
  onClosed,
  children,
}: FlightProps) {
  const group = useRef<THREE.Group>(null);
  const placed = useRef(false);
  const previous = useRef(new THREE.Vector2());
  const closed = useRef(false);

  const solve = (state: RootState, box: TileRect) => {
    const camera = state.camera as THREE.PerspectiveCamera;

    const distance = cardCameraDistance(camera.fov, camera.aspect);
    const halfHeight =
      distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const halfWidth = halfHeight * camera.aspect;

    const ndcX = ((box.x + box.width / 2) / state.size.width) * 2 - 1;
    const ndcY = -(((box.y + box.height / 2) / state.size.height) * 2 - 1);

    return {
      x: ndcX * halfWidth,
      y: ndcY * halfHeight,
      scale: ((box.height / state.size.height) * 2 * halfHeight) / CARD_HEIGHT,
    };
  };

  useFrame((state, rawDelta) => {
    const delta = frameDelta(rawDelta);
    const flight = group.current;

    if (!flight) {
      return;
    }

    const from = solve(state, rect);

    const slot = toRef?.current;
    const to = slot
      ? (() => {
          const b = slot.getBoundingClientRect();
          return solve(state, {
            x: b.left,
            y: b.top,
            width: b.width,
            height: b.height,
          });
        })()
      : { x: 0, y: 0, scale: 1 };

    if (!placed.current) {
      placed.current = true;
      flight.position.set(from.x, from.y, 0);
      flight.scale.setScalar(from.scale);
      previous.current.set(from.x, from.y);
    }

    // Until the card has drawn a few frames, hold it exactly over the tile
    // so the swap from the 2D tile is invisible.
    const target = open && launched ? to : from;

    const movingPosition = easing.damp3(
      flight.position,
      [target.x, target.y, 0],
      smoothing,
      delta,
    );
    const movingScale = easing.damp3(
      flight.scale,
      target.scale,
      smoothing,
      delta,
    );

    // Lean into the motion: tilt follows the card's on-screen velocity, so it
    // builds as the card leaves, eases off as it lands, and mirrors itself on
    // the way back. tanh caps it softly at the configured angle.
    const camera = state.camera as THREE.PerspectiveCamera;
    const viewHeight =
      2 *
      cardCameraDistance(camera.fov, camera.aspect) *
      Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const perSecond = delta > 0 ? 1 / delta / viewHeight : 0;
    const velocityX = (flight.position.x - previous.current.x) * perSecond;
    const velocityY = (flight.position.y - previous.current.y) * perSecond;
    previous.current.set(flight.position.x, flight.position.y);

    const maxTilt = THREE.MathUtils.degToRad(tilt);
    const movingRotation = easing.dampE(
      flight.rotation,
      [
        -maxTilt * Math.tanh(velocityY / FLIGHT_TILT_SPEED),
        maxTilt * Math.tanh(velocityX / FLIGHT_TILT_SPEED),
        0,
      ],
      smoothing,
      delta,
    );

    // Wait for the lean to settle too, so the card is flat when the 2D tile
    // takes over again.
    if (
      !open &&
      !movingPosition &&
      !movingScale &&
      !movingRotation &&
      !closed.current
    ) {
      closed.current = true;
      onClosed();
    }
  });

  return <group ref={group}>{children}</group>;
}

// Fires once the card has actually been drawn for a few frames: the first
// ones pay for shader compiles and texture uploads, and hiding the tile
// before then shows a blank or half-flown card.
const WARMUP_FRAMES = 3;

function Ready({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);

  useFrame(() => {
    frames.current += 1;

    if (frames.current === WARMUP_FRAMES) {
      onReady();
    }
  });

  return null;
}

export function CardGallery({
  cards,
  flightSmoothing = 0.12,
  flightTilt = 20,
  className = "",
}: CardGalleryProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rect, setRect] = useState<TileRect | null>(null);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [pinching, setPinching] = useState(false);
  const [warm, setWarm] = useState<CardEntry | null>(null);
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const glowRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number } | null>(null);

  const bindPinch = usePinch(
    ({ offset: [s], origin: [ox, oy], first, last, active }) => {
      if (first) {
        panStartRef.current = { x: ox, y: oy };
        setPinching(true);
      }
      if (last) {
        setPinching(false);
      }

      // While pinching, follow the gesture; on release, spring back to 1x
      // and re-centre. Card's easing on scale and position smooths both.
      zoomRef.current = active ? s : 1;
      panRef.current =
        active && panStartRef.current
          ? {
              x: ox - panStartRef.current.x,
              y: oy - panStartRef.current.y,
            }
          : { x: 0, y: 0 };
    },
    {
      scaleBounds: { min: 1, max: 1.2 },
      rubberband: true,
      from: [1, 0],
    },
  );

  const measure = (id: string): TileRect | null => {
    const element = tiles.current.get(id);

    if (!element) {
      return null;
    }

    const box = element.getBoundingClientRect();

    return { x: box.left, y: box.top, width: box.width, height: box.height };
  };

  const activate = (card: CardEntry) => {
    const measured = measure(card.id);

    if (!measured) {
      return;
    }

    setRect(measured);
    setActiveId(card.id);
    setReady(false);
    setOpen(true);
  };

  const collapse = () => {
    if (!activeId) {
      return;
    }

    setRect(measure(activeId) ?? rect);
    setOpen(false);
  };

  const finish = useCallback(() => {
    setActiveId(null);
    setRect(null);
    setReady(false);
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    panStartRef.current = null;
  }, []);

  const onReady = useCallback(() => {
    setReady(true);
  }, []);

  useLayoutEffect(() => {
    if (!activeId) {
      return;
    }

    const update = () => {
      const slot = slotRef.current;
      const glow = glowRef.current;

      if (!slot || !glow) {
        return;
      }

      const box = slot.getBoundingClientRect();
      const cx = ((box.left + box.width / 2) / window.innerWidth) * 100;
      const cy = ((box.top + box.height / 2) / window.innerHeight) * 100;

      glow.style.setProperty("--glow-cx", `${cx.toFixed(2)}%`);
      glow.style.setProperty("--glow-cy", `${cy.toFixed(2)}%`);
    };

    update();
    window.addEventListener("resize", update);

    return () => window.removeEventListener("resize", update);
  }, [activeId]);

  useLayoutEffect(() => {
    const panel = panelRef.current;

    if (!activeId || !panel) {
      return;
    }

    const update = () => {
      const overflows = panel.scrollHeight > panel.clientHeight + 1;
      const atTop = panel.scrollTop <= 1;
      const atBottom =
        panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;

      panel.style.setProperty("--fade-top", overflows && !atTop ? "1" : "0");
      panel.style.setProperty(
        "--fade-bottom",
        overflows && !atBottom ? "1" : "0",
      );
    };

    update();

    const observer = new ResizeObserver(update);
    observer.observe(panel);
    panel.addEventListener("scroll", update);

    return () => {
      observer.disconnect();
      panel.removeEventListener("scroll", update);
    };
  }, [activeId]);

  useEffect(() => {
    if (!activeId) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab" || event.key === "Escape") {
        event.preventDefault();
        collapse();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, collapse]);

  useEffect(() => {
    if (!activeId) {
      return;
    }

    const root = document.documentElement;
    const body = document.body;
    const scrollY = window.scrollY;

    const previousRootOverflow = root.style.overflow;
    const previousBodyPosition = body.style.position;
    const previousBodyTop = body.style.top;
    const previousBodyWidth = body.style.width;

    root.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";

    return () => {
      root.style.overflow = previousRootOverflow;
      body.style.position = previousBodyPosition;
      body.style.top = previousBodyTop;
      body.style.width = previousBodyWidth;
      window.scrollTo(0, scrollY);
    };
  }, [activeId]);

  const active = cards.find((card) => card.id === activeId) ?? null;

  return (
    <div className={className}>
      {/* Row lines come from .card-grid / .card-cell in index.css. */}
      <div
        className="card-grid grid content-start grid-cols-2 md:grid-cols-3 gap-(--gap) py-(--gap) px-(--pad-x) max-w-7xl mx-auto sm:my-(--gap) sm:w-[calc(100%-3rem)]"
        onPointerMove={(event) => {
          // The spotlight is a viewport-fixed background, so client
          // coordinates line it up with the cursor even while scrolling.
          if (event.pointerType !== "mouse") return;
          const { style } = event.currentTarget;
          style.setProperty("--mx", `${event.clientX}px`);
          style.setProperty("--my", `${event.clientY}px`);
        }}
      >
        {cards.map((card) => (
          <div key={card.id} className="card-cell">
            <button
              type="button"
              className="card-tile relative block w-full aspect-2.5/3.5 p-0 border-0 card-placeholder cursor-pointer overflow-hidden rounded-[5%/calc(5%*(2.5/3.5))] shadow-(--card-shadow)"
              ref={(element) => {
                if (element) {
                  tiles.current.set(card.id, element);
                } else {
                  tiles.current.delete(card.id);
                }
              }}
              style={{
                visibility:
                  activeId === card.id && ready ? "hidden" : "visible",
              }}
              onClick={() => activate(card)}
              onPointerEnter={() => setWarm(card)}
              onFocus={() => setWarm(card)}
            >
              <img
                className="card-tile-image absolute inset-0 block w-full h-full object-cover"
                src={card.preview ?? card.texture}
                alt=""
                onLoad={markTileImageDone}
                onError={markTileImageDone}
              />
              {/* Hover shine, shown only through the same foil masks the 3D
                  card uses: the photo's background, then the frame. */}
              {card.mask && <CardShine mask={card.mask} />}
              <img
                className="card-tile-image absolute inset-0 block w-full h-full"
                src={card.frame}
                alt=""
                onLoad={markTileImageDone}
                onError={markTileImageDone}
              />
              {card.frameMask && <CardShine mask={card.frameMask} />}
            </button>
          </div>
        ))}
      </div>

      {/* Always mounted so the WebGL context, compiled shaders and uploaded
          textures survive between opens. While closed it is hidden, ignores
          pointers and the canvas stops rendering. */}
      <div
        {...bindPinch()}
        aria-hidden={active ? undefined : true}
        className={`fixed inset-0 touch-none overscroll-contain [--column-height:min(75svh,calc(50vw*3.5/2.5),44rem)] [--panel-width:clamp(14rem,22vw,20rem)] ${
          active ? "" : "invisible pointer-events-none"
        }`}
      >
        <div
          className="absolute inset-0 bg-black/85 [backdrop-filter:blur(4px)] pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none"
          data-visible={open && ready ? "true" : "false"}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        <div
          ref={glowRef}
          className="absolute inset-0 mix-blend-screen pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out will-change-[opacity] motion-reduce:transition-none [background:radial-gradient(circle_at_calc(var(--glow-cx,50%)+var(--tilt-x,0)*18%)_calc(var(--glow-cy,50%)-var(--tilt-y,0)*18%),rgba(255,150,235,0.18)_0%,rgba(240,120,220,0.08)_22%,rgba(220,90,200,0.05)_45%,transparent_100%)]"
          data-visible={open && ready ? "true" : "false"}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        <Canvas
          flat
          dpr={[1, 2]}
          camera={{ fov: 40, position: [0, 0, 6] }}
          frameloop={active ? "always" : "never"}
          onPointerMissed={collapse}
          style={{
            // Hidden until the card has drawn: the canvas otherwise shows
            // its last frame from the previous open.
            visibility: ready ? "visible" : "hidden",
            ...(pinching ? { zIndex: 30 } : {}),
          }}
        >
          {warm && (
            <Suspense key={warm.id} fallback={null}>
              <Warm card={warm} />
            </Suspense>
          )}
          {active && rect && (
            <Suspense fallback={null}>
              <Flight
                key={active.id}
                rect={rect}
                toRef={slotRef}
                smoothing={flightSmoothing}
                open={open}
                launched={ready}
                tilt={flightTilt}
                onClosed={finish}
              >
                <Card
                  open={open && ready}
                  settle={flightSmoothing}
                  tiltTargetRef={glowRef}
                  zoomSourceRef={zoomRef}
                  panSourceRef={panRef}
                  src={active.src}
                  texture={active.texture}
                  mask={active.mask}
                  frame={active.frame}
                  frameMask={active.frameMask}
                  relief={active.relief ?? CARD_DEFAULTS.relief}
                  overscan={active.overscan ?? CARD_DEFAULTS.overscan}
                  holo={active.holo ?? CARD_DEFAULTS.holo}
                  frameHolo={active.frameHolo ?? CARD_DEFAULTS.frameHolo}
                  glareStrength={
                    active.glareStrength ?? CARD_DEFAULTS.glareStrength
                  }
                  glareSpread={active.glareSpread ?? CARD_DEFAULTS.glareSpread}
                  foilBandPeriod={
                    active.foilBandPeriod ?? CARD_DEFAULTS.foilBandPeriod
                  }
                  foilBandContrast={
                    active.foilBandContrast ?? CARD_DEFAULTS.foilBandContrast
                  }
                  maxTilt={active.maxTilt ?? CARD_DEFAULTS.maxTilt}
                />
                <Ready key={active.id} onReady={onReady} />
              </Flight>
            </Suspense>
          )}
        </Canvas>

        {active && (
          <>
            <div
              className="group absolute inset-0 grid items-center gap-10 py-[clamp(1rem,4vh,3rem)] px-[clamp(1rem,5vw,4rem)] pointer-events-none grid-cols-[auto_var(--panel-width)] justify-center max-md:grid-cols-1 max-md:grid-rows-[auto_minmax(0,1fr)] max-md:justify-stretch max-md:items-stretch max-md:gap-6 max-md:py-10 max-md:px-5"
              data-visible={open && ready ? "true" : "false"}
              style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
            >
              {/* card slot */}
              <div
                ref={slotRef}
                className="aspect-2.5/3.5 h-(--column-height) max-md:self-center max-md:h-auto max-md:w-[min(100%,calc(55svh*2.5/3.5))] max-md:justify-self-center"
                aria-hidden="true"
              />
              {/* text panel */}
              <aside
                ref={panelRef}
                className="no-scrollbar text-white/92 font-[system-ui,-apple-system,'Segoe_UI',sans-serif] flex flex-col max-md:justify-start justify-between gap-[clamp(1rem,2.5vh,2rem)] h-(--column-height) overflow-y-auto pointer-events-auto [touch-action:pan-y] overscroll-contain opacity-0 group-data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none mask-[linear-gradient(to_bottom,transparent_0%,black_calc(var(--fade-size,3rem)*var(--fade-top,0)),black_calc(100%-var(--fade-size,3rem)*var(--fade-bottom,0)),transparent_100%)] max-md:h-auto max-md:min-h-0 max-md:justify-self-stretch max-md:min-w-0"
              >
                <div>
                  <h2 className="m-0 mb-2 text-2xl leading-[1.55] text-white font-bold">
                    {active.name ?? active.id}
                  </h2>
                  <p className="m-0 mb-8 text-[0.95rem] leading-[1.55] text-white/75">
                    {active.info ?? LOREM_INFO}
                  </p>
                  <p className="m-0 text-xs leading-[1.55] text-white/50">
                    Photo: {active.photoCredit ?? "Chris Hyde / Getty Images"}
                  </p>
                </div>
                <div className="flex flex-col gap-[clamp(2.2rem,2.5vh,1.75rem)]">
                  {(() => {
                    const stats =
                      active.stats ?? (active.medals ? [] : LOREM_STATS);

                    if (stats.length === 0) {
                      return null;
                    }

                    return (
                      <dl className="flex flex-row flex-wrap gap-y-8 gap-x-18 m-0">
                        {stats.map((stat, index) => (
                          <div
                            key={`${stat.label}-${index}`}
                            className="flex flex-col gap-[0.1rem]"
                          >
                            <dt className="flex items-baseline gap-[0.15em] text-4xl font-medium leading-none tracking-[-0.02em]">
                              {stat.value}
                              {stat.suffix && (
                                <span className="text-xl font-normal tracking-normal text-white/80">
                                  {stat.suffix}
                                </span>
                              )}
                            </dt>
                            <dd className="mt-1 text-sm text-white/60 whitespace-pre-line">
                              {stat.label}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    );
                  })()}
                  {active.medals && <MedalHighlights medals={active.medals} />}
                </div>
              </aside>
            </div>

            {/* Mobile only; on desktop, clicking outside the card or pressing
              Escape closes it. */}
            <button
              type="button"
              aria-label="Close"
              onClick={collapse}
              className="group/close absolute top-[clamp(1rem,3vh,2rem)] right-[clamp(1rem,3vw,2rem)] z-40 grid md:hidden place-items-center size-11 rounded-full text-white bg-transparent cursor-pointer opacity-0 pointer-events-none data-[visible=true]:opacity-100 data-[visible=true]:pointer-events-auto transition-[opacity,background-color] ease-out hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
              data-visible={open && ready ? "true" : "false"}
              style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
            >
              {/* The ring is drawn here rather than as a CSS border: SVG strokes
                are anti-aliased along the curve, while a 1px border snaps to
                device pixels and looks jagged at fractional display scaling. */}
              <svg
                viewBox="0 0 44 44"
                className="size-full"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle
                  cx="22"
                  cy="22"
                  r="21.5"
                  strokeWidth={1}
                  className="opacity-80 transition-opacity group-hover/close:opacity-100"
                />
                <path d="M17 17l10 10M27 17L17 27" strokeWidth={1.5} />
              </svg>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
