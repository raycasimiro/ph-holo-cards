import { useEffect, useState } from "react";

// Temporary on-device diagnostics for the iOS Safari toolbar bugs.
// Shown only when the URL contains ?debug. Remove once the bugs are fixed.

export const debugEnabled = () =>
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("debug");

const describe = (element: Element | null) => {
  if (!element) {
    return "none";
  }

  const id = element.id ? `#${element.id}` : "";
  const classes =
    typeof element.className === "string" && element.className.trim()
      ? "." + element.className.trim().split(/\s+/).slice(0, 2).join(".")
      : "";
  const style = getComputedStyle(element);
  const extra = [
    style.position !== "static" ? style.position : "",
    style.backgroundColor !== "rgba(0, 0, 0, 0)" ? `bg ${style.backgroundColor}` : "",
    style.pointerEvents === "none" ? "pe:none" : "",
  ]
    .filter(Boolean)
    .join(", ");

  return `${element.tagName.toLowerCase()}${id}${classes}${extra ? ` [${extra}]` : ""}`;
};

const stackAt = (x: number, y: number) =>
  document
    .elementsFromPoint(x, y)
    .filter((element) => !element.closest("[data-debug-overlay]"))
    .slice(0, 3)
    .map(describe);

// Nearest ancestor that clips its content, for an element near the bottom.
const clipperOf = (element: Element | null) => {
  let current = element?.parentElement ?? null;

  while (current) {
    const style = getComputedStyle(current);

    if (style.overflowY !== "visible" || style.overflowX !== "visible") {
      const rect = current.getBoundingClientRect();
      return `${describe(current)} ovf ${style.overflowY}, bottom ${Math.round(rect.bottom)}`;
    }

    current = current.parentElement;
  }

  return "none (document)";
};

const unitHeight = (unit: string) => {
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;height:100${unit}`;
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return Math.round(height);
};

const snapshot = (start: number) => {
  const viewport = window.visualViewport;
  const x = window.innerWidth / 2;
  const bottom = window.innerHeight - 1;
  const strip = document.querySelector(".safari-toolbar-fixer");
  const stripRect = strip?.getBoundingClientRect();
  const tiles = [...document.querySelectorAll(".card-tile")];
  const lowTile = tiles.find((tile) => {
    const rect = tile.getBoundingClientRect();
    return rect.top < window.innerHeight && rect.bottom > window.innerHeight;
  });

  return [
    `t ${((performance.now() - start) / 1000).toFixed(1)}s  scrollY ${Math.round(window.scrollY)}`,
    `screen ${screen.width}x${screen.height}  inner ${window.innerWidth}x${window.innerHeight}`,
    `html client ${document.documentElement.clientHeight}  vv ${Math.round(viewport?.height ?? 0)} @${Math.round(viewport?.offsetTop ?? 0)}`,
    `svh ${unitHeight("svh")}  dvh ${unitHeight("dvh")}  lvh ${unitHeight("lvh")}`,
    `OverlayScrollbars: ${document.querySelector(".os-scrollbar") ? "ON" : "off"}`,
    `html ovf ${getComputedStyle(document.documentElement).overflowY}  body ovf ${getComputedStyle(document.body).overflowY} pos ${getComputedStyle(document.body).position}`,
    `strip: ${stripRect ? `${getComputedStyle(strip!).display} top ${Math.round(stripRect.top)} bottom ${Math.round(stripRect.bottom)}` : "missing"}`,
    `at y=${bottom}:`,
    ...stackAt(x, bottom).map((line) => `  ${line}`),
    `at y=${bottom - 40}:`,
    ...stackAt(x, bottom - 40).map((line) => `  ${line}`),
    `tile across bottom: ${lowTile ? describe(lowTile) : "none"}`,
    `  clipped by: ${lowTile ? clipperOf(lowTile) : "-"}`,
  ];
};

export function DebugOverlay() {
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    const start = performance.now();
    const update = () => setLines(snapshot(start));
    update();
    const timer = window.setInterval(update, 250);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <pre
      data-debug-overlay
      style={{
        position: "fixed",
        top: "35%",
        left: 4,
        right: 4,
        zIndex: 2147483646,
        margin: 0,
        padding: 6,
        font: "10px/1.3 ui-monospace, Menlo, monospace",
        color: "#0f0",
        background: "rgba(0, 0, 0, 0.7)",
        whiteSpace: "pre-wrap",
        wordBreak: "break-all",
        pointerEvents: "none",
      }}
    >
      {lines.join("\n")}
    </pre>
  );
}
