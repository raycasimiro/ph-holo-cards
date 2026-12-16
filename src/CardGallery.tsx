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
  CANVAS_DPR,
  USE_CARD_PREVIEW,
} from "./cardMetrics";
import { cardModelLoader } from "./cardModelLoader";
import { prepareFrameTextures, preparePhotoTextures } from "./cardTextures";
import { PackIntro } from "./PackIntro";
import { Card } from "./TradingCard";

function markTileImageDone(event: SyntheticEvent<HTMLImageElement>) {
  const tile = event.currentTarget.parentElement;

  if (!tile) {
    return;
  }

  // Decode now, while the tile may still be hidden, so showing it later
  // (e.g. when an intro card lands on it) doesn't decode on that frame.
  const image = event.currentTarget;
  const count = () => {
    const done = Number(tile.dataset.imagesDone ?? 0) + 1;
    tile.dataset.imagesDone = String(done);

    if (done >= Number(tile.dataset.imageCount ?? 1)) {
      tile.dataset.loaded = "true";
    }
  };
  if (event.type === "load" && image.decode) {
    image.decode().then(count, count);
  } else {
    count();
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
  /** 600x840 photo + frame in one image, for the tiles on touch devices. */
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
  headline?: string;
  photoCredit?: string;
}

const LOREM_STATS: CardStat[] = [
  { value: "62", label: "Lorem ipsum" },
  { value: "18", label: "Dolor sit" },
  { value: "3", label: "Amet" },
];

const LOREM_INFO =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.";

const STAT_CORNERS = {
  md: {
    tl: "md:rounded-tl-sm",
    tr: "md:rounded-tr-sm",
    bl: "md:rounded-bl-sm",
    br: "md:rounded-br-sm",
  },
  phone: {
    tl: "max-md:rounded-tl-sm",
    tr: "max-md:rounded-tr-sm",
    bl: "max-md:rounded-bl-sm",
    br: "max-md:rounded-br-sm",
  },
};

// The close button's three strokes, each a unit line placed by a transform so
// the X can animate into the arrow: centre, angle, then length.
const CLOSE_X = [
  "translate(22px, 22px) rotate(45deg) scaleX(14.14)",
  "translate(22px, 22px) rotate(-45deg) scaleX(14.14)",
  "translate(22px, 22px) rotate(0deg) scaleX(0)",
];
const BACK_ARROW = [
  "translate(18px, 25px) rotate(45deg) scaleX(8.49)",
  "translate(18px, 19px) rotate(-45deg) scaleX(8.49)",
  "translate(22px, 22px) rotate(0deg) scaleX(14)",
];

/** Stagger index for the panel's fade-up on open (see .panel-rise). */
function rise(index: number) {
  return { "--rise-index": index } as CSSProperties;
}

function statCorners(
  index: number,
  count: number,
  columns: number,
  names: (typeof STAT_CORNERS)["md"],
) {
  const row = Math.floor(index / columns);
  const column = index % columns;
  const endOfRow = column === columns - 1 || index === count - 1;
  const nothingBelow = index + columns >= count;

  return [
    row === 0 && column === 0 && names.tl,
    row === 0 && endOfRow && names.tr,
    nothingBelow && column === 0 && names.bl,
    nothingBelow && endOfRow && names.br,
  ]
    .filter(Boolean)
    .join(" ");
}

const MEDAL_COLORS: Record<CardMedal["type"], string> = {
  Gold: "#f5c518",
  Silver: "#c8ced5",
  Bronze: "#c17d3f",
};

function medalYear(medal: CardMedal) {
  const match = medal.event.match(/\b(\d{4})\b(?!.*\b\d{4}\b)/);
  return match ? Number(match[1]) : 0;
}

function medalEvent(medal: CardMedal) {
  return medal.event.replace(/\s*\b\d{4}\b\s*$/, "") || medal.event;
}

function MedalTable({ medals }: { medals: CardMedal[] }) {
  if (medals.length === 0) {
    return null;
  }

  const sorted = [...medals].sort((a, b) => medalYear(b) - medalYear(a));

  return (
    <section className="flex flex-col gap-3" aria-labelledby="medal-highlights">
      <h3
        id="medal-highlights"
        className="m-0 text-xs font-semibold uppercase tracking-[0.12em] text-[#f3f0ea]"
      >
        Highlights
      </h3>
      <table className="w-full border-collapse table-fixed text-[13px] tabular-nums">
        <colgroup>
          <col className="w-28" />
          <col />
          <col className="w-15" />
        </colgroup>
        <thead>
          <tr className="border-b border-[#3a3545] text-left text-[11px] font-normal uppercase tracking-[0.08em] text-[#a9a3b6]">
            <th scope="col" className="px-3 pb-2 font-normal">
              Medal
            </th>
            <th scope="col" className="px-3 pb-2 font-normal">
              Event
            </th>
            <th scope="col" className="px-3 pb-2 text-right font-normal">
              Year
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((medal, index) => {
            const year = medalYear(medal);

            return (
              <tr
                key={`${medal.event}-${medal.type}-${index}`}
                className="odd:bg-white/[0.045]"
              >
                <td className="px-3 py-3 align-middle font-medium text-[#f3f0ea]">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: MEDAL_COLORS[medal.type] }}
                      aria-hidden="true"
                    />
                    {medal.count} {medal.type}
                  </span>
                </td>
                <td className="px-3 py-3 align-middle text-[15px] leading-snug text-[#f3f0ea]">
                  {medalEvent(medal)}
                </td>
                <td className="px-3 py-3 text-right align-middle text-[#a9a3b6]">
                  {year || ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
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

    if (movingPosition || movingScale || movingRotation) {
      state.invalidate();
    }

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

  useFrame((state) => {
    frames.current += 1;

    if (frames.current < WARMUP_FRAMES) {
      state.invalidate();
    } else if (frames.current === WARMUP_FRAMES) {
      onReady();
    }
  });

  return null;
}

function InvalidateBridge({
  bridge,
}: {
  bridge: { current: (() => void) | null };
}) {
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    bridge.current = () => invalidate();
    return () => {
      bridge.current = null;
    };
  }, [bridge, invalidate]);

  return null;
}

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

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 1 && !canScroll(event.target)) {
        event.preventDefault();
      }
    };

    const lockedX = window.scrollX;
    const lockedY = window.scrollY;
    const onScroll = () => {
      if (window.scrollY !== lockedY || window.scrollX !== lockedX) {
        window.scrollTo(lockedX, lockedY);
      }
    };

    const root = document.documentElement;
    root.dataset.scrollLocked = "";

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll);

    return () => {
      delete root.dataset.scrollLocked;
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll);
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
  const invalidateRef = useRef<(() => void) | null>(null);
  const [warm, setWarm] = useState<CardEntry | null>(null);
  const [queued, setQueued] = useState<CardEntry | null>(null);
  const [intro, setIntro] = useState(() => !prefersReducedMotion());
  const [overlayTop, setOverlayTop] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectKey, setInspectKey] = useState(0);
  // Kept out of React state: re-rendering the whole grid on every landing
  // cost frames mid-flyout. Landed tiles are shown straight on the element.
  const landed = useRef(new Set<string>());
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const glowRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inspectRef = useRef<HTMLDivElement>(null);
  const flatRef = useRef<HTMLButtonElement>(null);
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
      invalidateRef.current?.();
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

  const measureElement = (element: Element | null): TileRect | null => {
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

    setOverlayTop(window.scrollY);
    setReady(false);
    setInspecting(false);

    if (isMobileViewer()) {
      setMobile(true);
      setRect(null);
      setWarm(card);
    } else {
      setMobile(false);
      setRect(measured);
    }

    setActiveId(card.id);
    setOpen(true);
  };

  const startInspect = () => {
    if (!mobile || inspecting) {
      return;
    }

    const launch = measureElement(flatRef.current);

    if (!launch) {
      return;
    }

    setRect(launch);
    setReady(false);
    setInspectKey((key) => key + 1);
    setInspecting(true);
  };

  const exitInspect = () => {
    setInspecting(false);
  };

  const endInspect = useCallback(() => {
    setRect(null);
    setReady(false);
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    panStartRef.current = null;
  }, []);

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
    setInspecting(false);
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
      const slot = mobile && inspecting ? inspectRef.current : slotRef.current;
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
    const content = contentRef.current;
    const onScroll = () => {
      update();
      invalidateRef.current?.();
    };
    content?.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("resize", update);
      content?.removeEventListener("scroll", onScroll);
    };
  }, [activeId, mobile, inspecting]);

  useLayoutEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = 0;
    }
  }, [activeId]);

  useLayoutEffect(() => {
    const flat = flatRef.current;
    const from = activeId ? measure(activeId) : null;

    if (!mobile || !flat || !from || prefersReducedMotion()) {
      return;
    }

    const to = flat.getBoundingClientRect();
    const scale = from.width / to.width;

    flat.style.transition = "none";
    flat.style.transformOrigin = "0 0";
    flat.style.transform = `translate(${from.x - to.left}px, ${from.y - to.top}px) scale(${scale})`;
    flat.getBoundingClientRect();

    const frame = requestAnimationFrame(() => {
      flat.style.transition = `transform ${Math.round(
        flightSmoothing * 2500,
      )}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      flat.style.transform = "";
    });

    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, mobile]);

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
        if (mobile && inspecting) {
          exitInspect();
        } else {
          collapse();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, open, collapse, mobile, inspecting]);

  useScrollLock(intro || Boolean(activeId && open));

  useEffect(() => {
    invalidateRef.current?.();
  }, [activeId, open, ready, dismissing, warm, pinching, rect, inspecting]);

  const onIntroLand = useCallback((id: string) => {
    landed.current.add(id);
    const tile = tiles.current.get(id);
    if (tile) {
      tile.style.visibility = "visible";
    }
  }, []);

  const onIntroDone = useCallback(() => {
    setIntro(false);
  }, []);

  const active = cards.find((card) => card.id === activeId) ?? null;
  const shown = (open || dismissing) && (mobile || ready) ? "true" : "false";
  const slide: CSSProperties = dismissing
    ? {
        transform: "translateX(-12%)",
        transition: `transform ${DISMISS_MS}ms ease-in`,
      }
    : {};

  return (
    <div className={className}>
      <div
        className="card-grid grid content-start grid-cols-2 md:grid-cols-3 gap-(--gap) py-(--gap) px-(--pad-x) max-w-7xl mx-auto sm:my-(--gap) sm:w-[calc(100%-3rem)] transition-[filter] ease-out data-[dimmed=true]:blur-[4px] motion-reduce:transition-none"
        // On phones the blur starts clearing as soon as the modal starts
        // closing, and quickly, instead of after the tint has faded out.
        data-dimmed={mobile && dismissing ? "false" : shown}
        style={{
          transitionDuration: `${mobile && dismissing ? 150 : flightSmoothing * 1000}ms`,
        }}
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
              data-image-count={USE_CARD_PREVIEW && card.preview ? 1 : 2}
              ref={(element) => {
                if (element) {
                  tiles.current.set(card.id, element);
                } else {
                  tiles.current.delete(card.id);
                }
              }}
              style={{
                visibility:
                  (intro && !landed.current.has(card.id)) ||
                  (activeId === card.id && (mobile || ready) && !dismissing)
                    ? "hidden"
                    : "visible",
              }}
              onClick={() => activate(card)}
              onPointerEnter={() => setWarm(card)}
              onFocus={() => setWarm(card)}
            >
              {USE_CARD_PREVIEW && card.preview ? (
                // One image instead of photo + frame + six masked, blended
                // shine layers: drawing those for the first time when an
                // intro card landed cost frames on iPhone. The shine only
                // shows on hover anyway.
                <img
                  className="card-tile-image absolute inset-0 block w-full h-full"
                  src={card.preview}
                  alt=""
                  draggable={false}
                  onLoad={markTileImageDone}
                  onError={markTileImageDone}
                />
              ) : (
                <>
                  <img
                    className="card-tile-image absolute inset-0 block w-full h-full object-cover"
                    src={card.texture}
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
                </>
              )}
              {(queued?.id === card.id ||
                (activeId === card.id && open && !ready && !mobile)) && (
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
        className={`absolute inset-x-0 h-lvh touch-none overscroll-contain [--column-height:min(75svh,calc(50vw*3.5/2.5),44rem)] [--panel-width:clamp(16rem,30vw,28.75rem)] ${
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
          className="absolute inset-x-0 -top-40 -bottom-40 bg-black/85 pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none"
          data-visible={shown}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        <div
          ref={glowRef}
          className="absolute inset-0 mix-blend-screen pointer-events-none opacity-0 data-[visible=true]:opacity-100 transition-opacity ease-out will-change-[opacity] motion-reduce:transition-none [background:radial-gradient(circle_at_calc(var(--glow-cx,50%)+var(--tilt-x,0)*18%)_calc(var(--glow-cy,50%)-var(--tilt-y,0)*18%),rgba(255,150,235,0.18)_0%,rgba(240,120,220,0.08)_22%,rgba(220,90,200,0.05)_45%,transparent_100%)]"
          data-visible={shown}
          style={{ transitionDuration: `${flightSmoothing * 1000}ms` }}
        />

        <Canvas
          flat
          dpr={CANVAS_DPR}
          camera={{ fov: 40, position: [0, 0, 6] }}
          frameloop={active ? "demand" : "never"}
          onPointerMissed={
            mobile ? (inspecting ? exitInspect : undefined) : collapse
          }
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100lvh",
            visibility: ready ? "visible" : "hidden",
            ...slide,
            ...((mobile ? inspecting : open) ? {} : { pointerEvents: "none" }),
            ...(pinching ? { zIndex: 30 } : {}),
          }}
        >
          <InvalidateBridge bridge={invalidateRef} />
          {warm && (
            <Suspense key={warm.id} fallback={null}>
              <Warm card={warm} />
            </Suspense>
          )}
          {active && rect && (
            <Suspense fallback={null}>
              <Flight
                key={mobile ? `${active.id}-${inspectKey}` : active.id}
                rect={rect}
                source={() =>
                  mobile ? measureElement(flatRef.current) : measure(active.id)
                }
                toRef={mobile ? inspectRef : slotRef}
                smoothing={flightSmoothing}
                open={mobile ? inspecting : open}
                launched={ready}
                hold={mobile ? false : dismissing}
                tilt={flightTilt}
                onClosed={mobile ? endInspect : finish}
              >
                <Card
                  open={(mobile ? inspecting : open || dismissing) && ready}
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
                <Ready
                  key={mobile ? `${active.id}-${inspectKey}` : active.id}
                  onReady={onReady}
                />
              </Flight>
            </Suspense>
          )}
        </Canvas>

        <div
          ref={contentRef}
          className="absolute inset-0 no-scrollbar md:pointer-events-none max-md:overflow-y-auto max-md:overflow-x-hidden max-md:overscroll-contain max-md:[touch-action:pan-y]"
          style={
            mobile && inspecting
              ? { overflow: "hidden", pointerEvents: "none" }
              : undefined
          }
        >
          {active && (
            <>
              <div
                className="group absolute inset-x-0 top-0 h-dvh grid items-center gap-10 py-[clamp(1rem,4vh,3rem)] px-[clamp(1rem,5vw,4rem)] pointer-events-none grid-cols-[auto_var(--panel-width)] justify-center max-md:h-auto max-md:min-h-[calc(100lvh+1px)] max-md:grid-cols-1 max-md:grid-rows-none max-md:content-start max-md:justify-stretch max-md:items-start max-md:gap-10 max-md:pt-10 max-md:px-5 max-md:pb-32"
                data-visible={shown}
                style={{
                  transitionDuration: `${flightSmoothing * 1000}ms`,
                  ...slide,
                }}
              >
                <div
                  ref={slotRef}
                  className="aspect-2.5/3.5 h-(--column-height) max-md:self-center max-md:h-auto max-md:w-[min(100%,calc(55svh*2.5/3.5))] max-md:justify-self-center"
                  aria-hidden={mobile ? undefined : true}
                >
                  {mobile && (
                    <button
                      ref={flatRef}
                      type="button"
                      aria-label={`Inspect ${active.name ?? active.id} in 3D`}
                      onClick={startInspect}
                      className="relative block w-full h-full p-0 border-0 card-placeholder cursor-pointer overflow-hidden rounded-[5%/calc(5%*(2.5/3.5))] pointer-events-auto will-change-transform"
                      style={{
                        visibility: rect && ready ? "hidden" : "visible",
                        pointerEvents: inspecting ? "none" : undefined,
                      }}
                    >
                      <img
                        className="absolute inset-0 block w-full h-full object-cover"
                        src={active.texture}
                        alt=""
                        draggable={false}
                      />
                      <img
                        className="absolute inset-0 block w-full h-full"
                        src={active.frame}
                        alt=""
                        draggable={false}
                      />
                      {inspecting && !ready && (
                        <span
                          className="card-spinner"
                          role="status"
                          aria-label="Loading 3D card"
                        />
                      )}
                    </button>
                  )}
                </div>
                <aside
                  ref={panelRef}
                  style={
                    mobile && inspecting
                      ? { opacity: 0, pointerEvents: "none" }
                      : undefined
                  }
                  className="no-scrollbar text-[#f3f0ea] font-['Inter',system-ui,sans-serif] flex flex-col max-md:justify-start justify-between gap-10 h-(--column-height) overflow-y-auto group-data-[visible=true]:pointer-events-auto [touch-action:pan-y] overscroll-contain opacity-0 group-data-[visible=true]:opacity-100 transition-opacity ease-out motion-reduce:transition-none mask-[linear-gradient(to_bottom,transparent_0%,black_calc(var(--fade-size,3rem)*var(--fade-top,0)),black_calc(100%-var(--fade-size,3rem)*var(--fade-bottom,0)),transparent_100%)] max-md:h-auto max-md:min-h-0 max-md:justify-self-stretch max-md:min-w-0 max-md:overflow-visible max-md:[mask-image:none]"
                >
                  <div className="flex flex-col gap-3.5">
                    <h2
                      className="panel-rise m-0 font-['Archivo','Inter',system-ui,sans-serif] [font-stretch:125%] text-[clamp(1.75rem,2.5vw,2.25rem)] font-black uppercase leading-[0.95] tracking-[-0.02em] text-[#f6f3ee]"
                      style={rise(0)}
                    >
                      {active.name ?? active.id}
                    </h2>
                    {active.headline && (
                      <p
                        className="panel-rise m-0 text-xs font-semibold uppercase tracking-[0.08em] text-[#f5c518]"
                        style={rise(1)}
                      >
                        {active.headline}
                      </p>
                    )}
                    <p
                      className="panel-rise m-0 mt-1 text-[0.97rem] leading-[1.6] text-[#cfcad8]"
                      style={rise(2)}
                    >
                      {active.info ?? LOREM_INFO}
                    </p>
                    <p
                      className="panel-rise m-0 mt-[26px] text-[11px] uppercase tracking-[0.06em] text-[#8f8a9c]"
                      style={rise(3)}
                    >
                      Photo: {active.photoCredit ?? "Chris Hyde / Getty Images"}
                    </p>
                  </div>
                  <div className="flex flex-col gap-9">
                    {(() => {
                      const stats =
                        active.stats ?? (active.medals ? [] : LOREM_STATS);

                      if (stats.length === 0) {
                        return null;
                      }

                      const columns = Math.min(Math.max(stats.length, 3), 4);

                      return (
                        <dl
                          className="panel-rise m-0 grid pt-px pl-px grid-cols-[repeat(var(--stat-columns),minmax(max-content,1fr))] max-md:grid-cols-[repeat(3,minmax(max-content,1fr))]"
                          style={
                            {
                              "--stat-columns": columns,
                              ...rise(4),
                            } as CSSProperties
                          }
                        >
                          {stats.map((stat, index) => (
                            <div
                              key={`${stat.label}-${index}`}
                              className={`-mt-px -ml-px flex flex-col-reverse justify-end gap-2.5 border border-[#4a4458] px-3.5 py-4 ${statCorners(index, stats.length, columns, STAT_CORNERS.md)} ${statCorners(index, stats.length, 3, STAT_CORNERS.phone)}`}
                            >
                              <dt className="text-[11px] leading-[1.45] uppercase tracking-[0.04em] text-[#a9a3b6] whitespace-pre-line">
                                {stat.label}
                              </dt>
                              <dd className="m-0 flex items-baseline gap-1 text-[2.25rem] md:text-[3.125rem] font-bold leading-[0.95] tracking-[-0.5px] tabular-nums">
                                {stat.value}
                                {stat.suffix && (
                                  <span className="text-xl font-medium tracking-normal text-[#cfcad8]">
                                    {stat.suffix}
                                  </span>
                                )}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      );
                    })()}
                    {active.medals && (
                      <div className="panel-rise" style={rise(5)}>
                        <MedalTable medals={active.medals} />
                      </div>
                    )}
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>

        {active && mobile && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 grid h-dvh place-items-center px-5"
            aria-hidden="true"
          >
            <div
              ref={inspectRef}
              className="aspect-2.5/3.5 w-[min(80%,calc(60svh*2.5/3.5))]"
            />
          </div>
        )}

        {active && (
          <>
            <button
              type="button"
              aria-label={
                mobile && inspecting ? "Back to card details" : "Close"
              }
              onClick={mobile && inspecting ? exitInspect : collapse}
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
                {/* X morphs into a back arrow in the mobile 3D view: the X's
                    two strokes shorten and slide left into the arrowhead,
                    and the shaft grows out of the middle. */}
                {(mobile && inspecting ? BACK_ARROW : CLOSE_X).map(
                  (stroke, index) => (
                    <line
                      key={index}
                      x1={-0.5}
                      x2={0.5}
                      y1={0}
                      y2={0}
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      className="transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                      style={{ transform: stroke, transformOrigin: "0 0" }}
                    />
                  ),
                )}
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
