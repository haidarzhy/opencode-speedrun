import type { Control } from "../contract"

/**
 * Cross-platform controller input through the browser Gamepad API.
 *
 * Chromium (and therefore Electron) exposes Xbox controllers on Windows (XInput), macOS (GameController) and Linux
 * (evdev) with the W3C "standard" mapping, so no native addon or device path is needed. The Gamepad API only reports
 * input to a focused, visible page, which matches the plugin's rule of acting on the focused window only.
 */

/** Standard-mapping button index → control. Index 16 (Guide) is reserved by the OS and left out. */
const BUTTONS: ReadonlyArray<readonly [number, Control]> = [
  [0, "a"],
  [1, "b"],
  [2, "x"],
  [3, "y"],
  [4, "lb"],
  [5, "rb"],
  [8, "view"],
  [9, "menu"],
  [10, "l3"],
  [11, "r3"],
  [12, "dpad-up"],
  [13, "dpad-down"],
  [14, "dpad-left"],
  [15, "dpad-right"],
]

const TRIGGERS: ReadonlyArray<readonly [number, Control]> = [
  [6, "lt"],
  [7, "rt"],
]

const TRIGGER_DOWN = 0.5
const TRIGGER_UP = 0.3

export type PadEdge = { control: Control; pressed: boolean }

/** The minimal slice of the DOM `Gamepad` this module reads, so it can be tested without a browser. */
export type PadSnapshot = {
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value: number }>
}

/**
 * Compares a snapshot with the controls held so far and returns the press/release edges, updating `held` in place.
 * Triggers use hysteresis so a half-pressed trigger does not flicker.
 */
export function diffPad(snapshot: PadSnapshot, held: Set<Control>): PadEdge[] {
  const edges: PadEdge[] = []
  const set = (control: Control, next: boolean) => {
    if (held.has(control) === next) return
    if (next) held.add(control)
    else held.delete(control)
    edges.push({ control, pressed: next })
  }
  for (const [index, control] of BUTTONS) {
    set(control, !!snapshot.buttons[index]?.pressed)
  }
  for (const [index, control] of TRIGGERS) {
    const value = snapshot.buttons[index]?.value ?? 0
    set(control, held.has(control) ? value > TRIGGER_UP : value >= TRIGGER_DOWN)
  }
  return edges
}

/** Releases every held control, e.g. when the window loses focus or the pad disconnects. */
export function releaseAll(held: Set<Control>): PadEdge[] {
  const edges = Array.from(held, (control) => ({ control, pressed: false }))
  held.clear()
  return edges
}

function pickPad(): Gamepad | undefined {
  const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : []
  let fallback: Gamepad | undefined
  for (const pad of pads) {
    if (!pad || !pad.connected || pad.buttons.length < 16) continue
    if (pad.mapping === "standard") return pad
    fallback ??= pad
  }
  return fallback
}

export interface PadPollerOptions {
  /** Whether this window should read the pad now (input source is the Gamepad API and the controller is enabled). */
  active(): boolean
  onEdge(edge: PadEdge): void
  onStatus(connected: boolean, name: string): void
}

/** Polls the Gamepad API while this window is focused. Returns a dispose function. */
export function startPadPoller(options: PadPollerOptions): () => void {
  const held = new Set<Control>()
  let lastStatus = ""
  let wasFocused = false

  const status = (connected: boolean, name: string) => {
    const key = `${connected}\n${name}`
    if (key === lastStatus) return
    lastStatus = key
    options.onStatus(connected, name)
  }

  const flush = () => {
    for (const edge of releaseAll(held)) options.onEdge(edge)
  }

  const tick = () => {
    const focused = document.hasFocus() && document.visibilityState === "visible"
    if (!focused || !options.active()) {
      if (wasFocused) flush()
      wasFocused = false
      return
    }
    wasFocused = true
    const pad = pickPad()
    if (!pad) {
      flush()
      status(false, "")
      return
    }
    status(true, pad.id)
    for (const edge of diffPad(pad, held)) options.onEdge(edge)
  }

  const timer = setInterval(tick, 16)
  const onBlur = () => flush()
  window.addEventListener("blur", onBlur)
  return () => {
    clearInterval(timer)
    window.removeEventListener("blur", onBlur)
    flush()
  }
}
