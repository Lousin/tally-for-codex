import type { App } from "@modelcontextprotocol/ext-apps";

type Host = NonNullable<ReturnType<App["getHostContext"]>>;
type Sides = Record<"top" | "right" | "bottom" | "left", number>;
type Rect = { x: number; y: number; width: number; height: number };
const rectKey = "openai/occludingRects";
const gap = 10;

function validRect(r: unknown): r is Rect {
  if (!r || typeof r !== "object") return false;
  const { x, y, width, height } = r as Rect;
  return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;
}

// The host reports CSS pixels relative to the app viewport. Insets and
// occlusions can describe the same area, so intersect them rather than adding.
export function viewportInsets(width: number, height: number, safe: Partial<Sides>,
                               reported: unknown, legacyGlobal: boolean): Sides {
  const edge = (n = 0, max: number) => Number.isFinite(n) ? Math.min(Math.max(0, Math.ceil(n)), Math.max(0, max - 1)) : 0;
  const left = edge(safe.left, width), right = edge(safe.right, width - left);
  const top = edge(safe.top, height), bottom = edge(safe.bottom, height - top);
  const rects = Array.isArray(reported) ? reported.filter(validRect) : [];
  // [] explicitly means clear. Only an older global host needs a default.
  if (legacyGlobal && !rects.length && !(Array.isArray(reported) && !reported.length)) {
    return { top, left, right, bottom: Math.max(bottom, Math.min(96, Math.floor((height - top) / 4))) };
  }

  // Keep the largest continuous band free for the entire scrolling page.
  // This also handles a floating composer moved to the top or middle.
  const end = height - bottom;
  const blocks = rects.filter(r => r.x < width - right && r.x + r.width > left &&
                                  r.y < end && r.y + r.height > top)
                      .sort((a, b) => a.y - b.y);
  let cursor = top, start = top, available = 0;
  function consider(until: number) {
    if (until - cursor > available) {
      start = cursor;
      available = until - cursor;
    }
  }
  for (const r of blocks) {
    consider(Math.floor(r.y) - gap);
    cursor = Math.max(cursor, Math.ceil(r.y + r.height) + gap);
  }
  consider(end);
  return { left, right, top: start, bottom: available ? height - start - available : bottom };
}

export function bindViewport(viewport: HTMLElement) {
  const root = document.documentElement;
  const global = document.body.dataset.entry === "global";
  let full = global;
  let safe: Partial<Sides> = {};
  let rects: unknown;
  let last = "";

  function layout() {
    const { innerWidth: width, innerHeight: height } = window;
    const bounds = viewportInsets(width, height, safe, full ? rects : [], full && global);
    const key = [full, width, height, ...Object.values(bounds)].join("/");
    if (key === last) return;
    last = key;
    const pinned = viewport.scrollTop > 0 &&
      viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2;
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && viewport.contains(active) ? active : null;
    const old = focused?.getBoundingClientRect();
    const frame = old && viewport.getBoundingClientRect();

    root.toggleAttribute("data-windowed", full);
    root.toggleAttribute("data-short", full && height - bounds.top - bounds.bottom <= 480);
    for (const side of ["top", "right", "bottom", "left"] as const) {
      root.style.setProperty(`--safe-${side}`, `${bounds[side]}px`);
    }
    if (full && pinned) viewport.scrollTop = viewport.scrollHeight;
    // Follow a visible keyboard target when the composer grows. An old
    // offscreen selection must not pull the reader away from their position.
    if (full && focused && old && frame && old.bottom > frame.top && old.top < frame.bottom) {
      const next = focused.getBoundingClientRect();
      if (next.bottom > height - bounds.bottom || next.top < bounds.top) {
        focused.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    viewport.dispatchEvent(new Event("usage-layout"));
  }

  window.addEventListener("resize", layout);
  window.visualViewport?.addEventListener("resize", layout);
  layout();
  return (ctx?: Host) => {
    if (!ctx) return;
    if (ctx.displayMode !== undefined) full = ctx.displayMode === "fullscreen";
    if ("safeAreaInsets" in ctx) safe = ctx.safeAreaInsets ?? {};
    // Notifications are deltas. Do not drop the last rectangle on a theme change.
    if (!full) rects = undefined;
    else if (rectKey in ctx) rects = ctx[rectKey];
    layout();
  };
}
