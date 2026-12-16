export type ScrollKind = "line.up" | "line.down" | "page.up" | "page.down" | "top" | "bottom"

export interface ScrollCandidate {
  tag: string
  slot: string
  component: string
  id: string
  className: string
  top: number
  left: number
  width: number
  height: number
  scrollTop: number
  scrollHeight: number
  clientHeight: number
  messages: number
  score: number
}

const EXCLUDE_SELECTOR = [
  '[data-component="dialog-v2"]',
  '[role="dialog"]',
  '[data-slot="navigation-scroll"]',
  '[data-component="navigation-list"]',
  '[data-slot="menu-scroll-viewport"]',
  '[data-slot="home-projects-scroll"]',
  '[data-slot="home-sessions-list"]',
  '[data-component="tabs"]',
  "header",
  "nav",
  "aside",
].join(",")

function describe(el: Element): ScrollCandidate | undefined {
  if (!(el instanceof HTMLElement)) return undefined
  const style = getComputedStyle(el)
  const overflowY = style.overflowY
  if (overflowY !== "auto" && overflowY !== "scroll" && overflowY !== "overlay") return undefined
  if (el.scrollHeight <= el.clientHeight + 24) return undefined
  if (el.matches("textarea, input, [contenteditable='true']")) return undefined

  const rect = el.getBoundingClientRect()
  if (rect.width < 40 || rect.height < 40) return undefined
  if (style.visibility === "hidden" || style.display === "none") return undefined
  if (el.closest(EXCLUDE_SELECTOR)) return undefined

  const messages = el.querySelectorAll(
    '[data-message-id], [data-timeline-row], [data-component="markdown"]',
  ).length

  let score = (rect.width * rect.height) / 1000
  score += messages * 450
  if (el.closest("main")) score += 600
  if (rect.width < 300) score -= 2000
  if (rect.height < 150) score -= 1500
  if (rect.left < 0 || rect.top < 0) score -= 200

  return {
    tag: el.tagName.toLowerCase(),
    slot: el.getAttribute("data-slot") ?? "",
    component: el.getAttribute("data-component") ?? "",
    id: el.id ?? "",
    className: typeof el.className === "string" ? el.className.slice(0, 120) : "",
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    scrollTop: Math.round(el.scrollTop),
    scrollHeight: Math.round(el.scrollHeight),
    clientHeight: Math.round(el.clientHeight),
    messages,
    score: Math.round(score),
  }
}

export function scrollCandidates(): ScrollCandidate[] {
  const result: ScrollCandidate[] = []
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const info = describe(el)
    if (info) result.push(info)
  }
  return result.sort((a, b) => b.score - a.score).slice(0, 12)
}

function findScrollContainer(): HTMLElement | undefined {
  let best: HTMLElement | undefined
  let bestScore = 250

  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const info = describe(el)
    if (!info || info.score <= bestScore) continue
    // describe() already filtered to visible, scrollable, non-excluded elements.
    if (!(el instanceof HTMLElement)) continue
    best = el
    bestScore = info.score
  }
  return best
}

export type ScrollResult =
  | { ok: true; top: number; max: number; target: string }
  | { ok: false; error: string; candidates: ScrollCandidate[] }

/**
 * P0 DOM adapter for the session timeline. This is the only module coupled to
 * OpenCode's renderer DOM; the selector heuristics live here on purpose.
 */
export function scrollTimeline(kind: ScrollKind): ScrollResult {
  const container = findScrollContainer()
  if (!container) {
    return {
      ok: false,
      error: "No scrollable timeline container found",
      candidates: scrollCandidates(),
    }
  }

  const page = Math.max(200, Math.round(container.clientHeight * 0.85))
  const line = 72

  switch (kind) {
    case "line.up":
      container.scrollBy({ top: -line, behavior: "auto" })
      break
    case "line.down":
      container.scrollBy({ top: line, behavior: "auto" })
      break
    case "page.up":
      container.scrollBy({ top: -page, behavior: "auto" })
      break
    case "page.down":
      container.scrollBy({ top: page, behavior: "auto" })
      break
    case "top":
      container.scrollTo({ top: 0, behavior: "auto" })
      break
    case "bottom":
      container.scrollTo({ top: container.scrollHeight, behavior: "auto" })
      break
  }

  return {
    ok: true,
    top: Math.round(container.scrollTop),
    max: Math.round(container.scrollHeight - container.clientHeight),
    target: `${container.tagName.toLowerCase()}#${container.id || "-"}.${String(container.className || "-").slice(0, 48)}`,
  }
}
