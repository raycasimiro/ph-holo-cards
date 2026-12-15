import type { RootState } from "@react-three/fiber";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { usePinch } from "@use-gesture/react";
import * as easing from "maath/easing";
import type {
  CSSProperties,
  ReactNode,
  RefObject,
  SyntheticEvent,
} from "react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import type { TileRect } from "./cardMetrics";
import {
  CARD_DEFAULTS,
  NO_MASK,
  cardCameraDistance,
  frameDelta,
  tileToWorld,
} from "./cardMetrics";
import { cardModelLoader } from "./cardModelLoader";
import { prepareFrameTextures, preparePhotoTextures } from "./cardTextures";
import { PackIntro } from "./PackIntro";
import { Card } from "./TradingCard";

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
  flightTilt?: number;
  className?: string;
}

interface FlightProps {
  rect: TileRect;
  source?: () => TileRect | null;
  toRef?: RefObject<HTMLElement | null>;
  smoothing: number;
  open: boolean;
  launched: boolean;
  hold?: boolean;
  tilt: number;
  onClosed: () => void;
  children: ReactNode;
}

function Warm({ card }: { card: CardEntry }) {
  const gl = useThree((state) => state.gl);
  useLoader(cardModelLoader, card.src);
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

const FLIGHT_TILT_SPEED = 3;

function Flight({
  rect,
  source,
  toRef,
  smoothing,
  open,
  launched,
  hold = false,
  tilt,
  onClosed,
  children,
}: FlightProps) {
  const group = useRef<THREE.Group>(null);
  const placed = useRef(false);
  const previous = useRef(new THREE.Vector2());
  const lastTarget = useRef<{
    heading: "to" | "from";
    x: number;
    y: number;
  } | null>(null);
  const closed = useRef(false);

  // Page rects are relative to the viewport; convert them to the canvas, which
  // scrolls with the card view's content on mobile.
  const solve = (state: RootState, box: TileRect) => {
    const canvas = state.gl.domElement.getBoundingClientRect();
    return tileToWorld(state.camera as THREE.PerspectiveCamera, state.size, {
      ...box,
      x: box.x - canvas.left,
      y: box.y - canvas.top,
    });
  };

  useFrame((state, rawDelta) => {
    const delta = frameDelta(rawDelta);
    const flight = group.current;

    if (!flight) {
      return;
    }

    const from = solve(state, source?.() ?? rect);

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

    const heading = (open && launched) || hold ? "to" : "from";
    const target = heading === "to" ? to : from;

    const last = lastTarget.current;
    if (last && last.heading === heading) {
      const dx = target.x - last.x;
      const dy = target.y - last.y;
      flight.position.x += dx;
      flight.position.y += dy;
      previous.current.x += dx;
      previous.current.y += dy;
    }
    lastTarget.current = { heading, x: target.x, y: target.y };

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

    if (
      !open &&
      !hold &&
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

// Keys that scroll the page when nothing focused handles them.
const SCROLL_KEYS = new Set([
  " ",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);

function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) {
      return;
    }

    // Block scrolling with events instead of styling <html>/<body>. Changing
    // their overflow or position stops the document being the scroller, which
    // breaks the sticky .safari-toolbar-fixer strip and lets iOS Safari 26
    // paint an opaque toolbar.
    const canScroll = (target: EventTarget | null) => {
      let element = target instanceof Element ? target : null;

      while (element && element !== document.body) {
        const { overflowY } = getComputedStyle(element);

        if (
          (overflowY === "auto" || overflowY === "scroll") &&
          element.scrollHeight > element.clientHeight
        ) {
          return true;
        }

        element = element.parentElement;
      }

      return false;
    };

    const onWheel = (event: WheelEvent) => {
      if (!canScroll(event.target)) {
        event.preventDefault();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const onPage =
        target === document.body ||
        target === document.documentElement ||
        target === null;

      if (onPage && SCROLL_KEYS.has(event.key)) {
        event.preventDefault();
      }
    };

    // Touch drags outside a scrollable area would otherwise scroll the page
    // behind the overlay on iOS.
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 1 && !canScroll(event.target)) {
        event.preventDefault();
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [locked]);
}

const DISMISS_MS = 320;

function isMobileViewer() {
  return window.matchMedia("(width < 48rem)").matches;
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function CardGallery({
  cards,
  flightSmoothing = 0.18,
  flightTilt = 42,
  className = "",
}: CardGalleryProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rect, setRect] = useState<TileRect | null>(null);
  const [open, setOpen] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [ready, setReady] = useState(false);
  const [pinching, setPinching] = useState(false);
  const [warm, setWarm] = useState<CardEntry | null>(null);
  const [queued, setQueued] = useState<CardEntry | null>(null);
  const [intro, setIntro] = useState(() => !prefersReducedMotion());
  const [overlayTop, setOverlayTop] = useState(0);
  const [landed, setLanded] = useState<ReadonlySet<string>>(() => new Set());
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const glowRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const preloadModels = () => {
      for (const card of cards) {
        useLoader.preload(cardModelLoader, card.src);
      }
    };

    if (document.readyState === "complete") {
      preloadModels();
      return;
    }

    window.addEventListener("load", preloadModels, { once: true });

    return () => window.removeEventListener("load", preloadModels);
  }, [cards]);

  const bindPinch = usePinch(
    ({ offset: [s], origin: [ox, oy], first, last, active }) => {
      if (first) {
        panStartRef.current = { x: ox, y: oy };
        setPinching(true);
      }
      if (last) {
        setPinching(false);
      }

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
    if (card.id === activeId) {
      setQueued(null);
      setDismissing(false);
      setOpen(true);
      return;
    }

    if (activeId) {
      setQueued(card);
      setWarm(card);
      return;
    }

    const measured = measure(card.id);

    if (!measured) {
      return;
    }

    setRect(measured);
    setOverlayTop(window.scrollY);
    setActiveId(card.id);
    setReady(false);
    setOpen(true);
  };

  const collapse = () => {
    if (!activeId) {
      return;
    }

    setRect(measure(activeId) ?? rect);
    setDismissing(isMobileViewer());
    setOpen(false);
  };

  const finish = useCallback(() => {
    setDismissing(false);
    setActiveId(null);
    setRect(null);
    setReady(false);
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    panStartRef.current = null;
  }, []);

  useEffect(() => {
    if (!dismissing) {
      return;
    }

    const timer = window.setTimeout(
      finish,
      prefersReducedMotion() ? 0 : DISMISS_MS * 3,
    );

    return () => window.clearTimeout(timer);
  }, [dismissing, finish]);

  useEffect(() => {
    if (activeId || !queued) {
      return;
    }

    setQueued(null);
    activate(queued);
  }, [activeId, queued]);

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
    // On mobile the whole card view scrolls, carrying the card with it.
    const content = contentRef.current;
    content?.addEventListener("scroll", update, { passive: true });

    return () => {
      window.removeEventListener("resize", update);
      content?.removeEventListener("scroll", update);
    };
  }, [activeId]);

  // Start each card at the top when switching cards on mobile.
  useLayoutEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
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
    if (!activeId || !open) {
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
  }, [activeId, open, collapse]);

  useScrollLock(intro || Boolean(activeId && open));

  const onIntroLand = useCallback((id: string) => {
    setLanded((previous) => new Set(previous).add(id));
  }, []);

  const onIntroDone = useCallback(() => {
    setIntro(false);
  }, []);

  const active = cards.find((card) => card.id === activeId) ?? null;
  const shown = (open || dismissing) && ready ? "true" : "false";
  const slide: CSSProperties = dismissing
    ? {
        transform: "translateX(-12%)",
        transition: `transform ${DISMISS_MS}ms ease-in`,
      }
    : {};

  return (
    <div className={className}>
      <div
        className="card-grid grid content-start grid-cols-2 md:grid-cols-3 gap-(--gap) py-(--gap) px-(--pad-x) max-w-7xl mx-auto sm:my-(--gap) sm:w-[calc(100%-3rem)]"
        onPointerMove={(event) => {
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
              className="card-tile relative block w-full aspect-2.5/3.5 p-0 border-0 card-placeholder cursor-pointer overflow-hidden rounded-[5%/calc(5%*(2.5/3.5))]"
              ref={(element) => {
                if (element) {
                  tiles.current.set(card.id, element);
                } else {
                  tiles.current.delete(card.id);
                }
              }}
              style={{
                visibility:
                  (intro && !landed.has(card.id)) ||
                  (activeId === card.id && ready && !dismissing)
                    ? "hidden"
                    : "visible",
              }}
              onClick={() => activate(card)}
              onPointerEnter={() => setWarm(card)}
              onFocus={() => setWarm(card)}
            >
              <img
                className="card-tile-image absolute inset-0 block w-full h-full object-cover"
                src={card.preview ?? card.texture}
                alt=""
                draggable={false}
                onLoad={markTileImageDone}
                onError={markTileImageDone}
              />
              {card.mask && <CardShine mask={card.mask} />}
              <img
                className="card-tile-image absolute inset-0 block w-full h-full"
                src={card.frame}
                alt=""
                draggable={false}
                onLoad={markTileImageDone}
                onError={markTileImageDone}
              />
              {card.frameMask && <CardShine mask={card.frameMask} />}
              {(queued?.id === card.id ||
                (activeId === card.id && open && !ready)) && (
                <span
                  className="card-spinner"
                  role="status"
                  aria-label="Loading card"
                />
              )}
            </button>
          </div>
        ))}
      </div>

      {!intro && (
        <footer className="flex flex-col items-center gap-1 text-center text-xs sm:text-sm text-white/50 sm:pt-0 pt-5 pb-10 sm:pb-20">
          <img
            src={`${import.meta.env.BASE_URL}raycasimiro.svg`}
            alt="Ray Casimiro logo"
            className="mb-3 h-10 w-auto opacity-50"
            draggable={false}
          />
          <p>A passion project by Ray Casimiro</p>
          <a
            href="https://www.raycasimiro.com/?utm_source=team-pinas-holo-cards&utm_medium=footer"
            target="_blank"
            rel="noopener"
            className="text-white/50 underline transition-colors hover:text-white"
          >
            raycasimiro.com
          </a>
        </footer>
      )}

      <div
        {...bindPinch()}
        aria-hidden={active ? undefined : true}
        className={`absolute inset-x-0 h-lvh touch-none overscroll-contain [--column-height:min(75svh,calc(50vw*3.5/2.5),44rem)] [--panel-width:clamp(14rem,22vw,20rem)] ${
          active
            ? open
              ? ""
              : "pointer-events-none"
            : "invisible pointer-events-none"
        }`}
        onTransitionEnd={(event) => {
          if (
            dismissing &&
            event.target === event.currentTarget &&
            event.propertyName === "opacity"
          ) {
            finish();
          }
        }}
        // Absolute at the scroll position where the card opened, not fixed:
        // iOS Safari 26 clips fixed elements at the top of its floating
        // toolbar. Scrolling is locked while the card is open.
        style={{
          top: active ? overlayTop : 0,
          ...(dismissing
            ? {
                opacity: 0,
                transition: `opacity ${DISMISS_MS}ms ease-in`,
              }
            : undefined),
        }}
      >
        <div
          className="absolute inset-x-0 -top-40 -bottom-40 bg-black/85 [backdrop-filter:blur(4px)] pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none"
          data-visible={shown}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        <div
          ref={glowRef}
          className="absolute inset-0 mix-blend-screen pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out will-change-[opacity] motion-reduce:transition-none [background:radial-gradient(circle_at_calc(var(--glow-cx,50%)+var(--tilt-x,0)*18%)_calc(var(--glow-cy,50%)-var(--tilt-y,0)*18%),rgba(255,150,235,0.18)_0%,rgba(240,120,220,0.08)_22%,rgba(220,90,200,0.05)_45%,transparent_100%)]"
          data-visible={shown}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        {/* On mobile this is the scroller: the canvas and the text scroll
            together natively, so the 3D card never lags behind. */}
        <div
          ref={contentRef}
          className="absolute inset-0 no-scrollbar max-md:overflow-y-auto max-md:overflow-x-hidden max-md:overscroll-contain max-md:[touch-action:pan-y]"
        >
          <Canvas
            flat
            dpr={[1, 2]}
            camera={{ fov: 40, position: [0, 0, 6] }}
            frameloop={active ? "always" : "never"}
            onPointerMissed={collapse}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100lvh",
              visibility: ready ? "visible" : "hidden",
              ...slide,
              ...(open ? {} : { pointerEvents: "none" }),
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
                  source={() => measure(active.id)}
                  toRef={slotRef}
                  smoothing={flightSmoothing}
                  open={open}
                  launched={ready}
                  hold={dismissing}
                  tilt={flightTilt}
                  onClosed={finish}
                >
                  <Card
                    open={(open || dismissing) && ready}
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
                    glareSpread={
                      active.glareSpread ?? CARD_DEFAULTS.glareSpread
                    }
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
                className="group absolute inset-x-0 top-0 h-dvh grid items-center gap-10 py-[clamp(1rem,4vh,3rem)] px-[clamp(1rem,5vw,4rem)] pointer-events-none grid-cols-[auto_var(--panel-width)] justify-center max-md:h-auto max-md:min-h-[calc(100lvh+1px)] max-md:grid-cols-1 max-md:grid-rows-none max-md:content-start max-md:justify-stretch max-md:items-start max-md:gap-6 max-md:pt-10 max-md:px-5 max-md:pb-32"
                data-visible={shown}
                style={{
                  transitionDuration: `${flightSmoothing * 1000}ms`,
                  ...slide,
                }}
              >
                <div
                  ref={slotRef}
                  className="aspect-2.5/3.5 h-(--column-height) max-md:self-center max-md:h-auto max-md:w-[min(100%,calc(55svh*2.5/3.5))] max-md:justify-self-center"
                  aria-hidden="true"
                />
                <aside
                  ref={panelRef}
                  className="no-scrollbar text-white/92 font-[system-ui,-apple-system,'Segoe_UI',sans-serif] flex flex-col max-md:justify-start justify-between gap-[clamp(1rem,2.5vh,2rem)] h-(--column-height) overflow-y-auto group-data-[visible=true]:pointer-events-auto [touch-action:pan-y] overscroll-contain opacity-0 group-data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none mask-[linear-gradient(to_bottom,transparent_0%,black_calc(var(--fade-size,3rem)*var(--fade-top,0)),black_calc(100%-var(--fade-size,3rem)*var(--fade-bottom,0)),transparent_100%)] max-md:h-auto max-md:min-h-0 max-md:justify-self-stretch max-md:min-w-0 max-md:overflow-visible max-md:[mask-image:none]"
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
                    {active.medals && (
                      <MedalHighlights medals={active.medals} />
                    )}
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>

        {active && (
          <>
            <button
              type="button"
              aria-label="Close"
              onClick={collapse}
              className="group/close absolute top-[clamp(1rem,3vh,2rem)] right-[clamp(1rem,3vw,2rem)] z-40 grid md:hidden place-items-center size-11 rounded-full text-white bg-transparent cursor-pointer opacity-0 pointer-events-none data-[visible=true]:opacity-100 data-[visible=true]:pointer-events-auto transition-[opacity,background-color] ease-out hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
              data-visible={shown}
              style={{
                transitionDuration: `${flightSmoothing * 1000}ms`,
                ...slide,
              }}
            >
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

      {intro && (
        <PackIntro
          cards={cards}
          measure={measure}
          onLand={onIntroLand}
          onDone={onIntroDone}
        />
      )}
    </div>
  );
}
