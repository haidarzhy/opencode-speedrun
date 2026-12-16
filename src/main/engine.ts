import type { WindowMode } from "../contract"
import type { Control, InputEvent } from "./gamepad"

export type Binding =
  | { action: string; repeat?: { delay: number; every: number } }
  | { hold: { ms: number; action: string; tapAction?: string } }

type Held = {
  binding: Binding
  holdTimer?: NodeJS.Timeout
  holdFired?: boolean
  tapAction?: string
  repeatDelayTimer?: NodeJS.Timeout
  repeatTimer?: NodeJS.Timeout
}

export interface BindingEngineOptions {
  mode(): WindowMode
  emit(action: string): void
}

/** Resolves a controller control to an action for the currently focused window's mode. */
export function resolveBinding(mode: WindowMode, control: Control): Binding | undefined {
  switch (mode) {
    case "normal":
      switch (control) {
        case "dpad-left":
          return { action: "tab.prev", repeat: { delay: 420, every: 240 } }
        case "dpad-right":
          return { action: "tab.next", repeat: { delay: 420, every: 240 } }
        case "dpad-up":
          return { action: "scroll.line.up", repeat: { delay: 360, every: 75 } }
        case "dpad-down":
          return { action: "scroll.line.down", repeat: { delay: 360, every: 75 } }
        case "lt":
          return { action: "scroll.page.up", repeat: { delay: 450, every: 360 } }
        case "rt":
          return { action: "scroll.page.down", repeat: { delay: 450, every: 360 } }
        case "l3":
          return { action: "scroll.top" }
        case "r3":
          return { action: "scroll.bottom" }
        case "a":
          return { action: "answer.open" }
        case "x":
          return { action: "dictate.toggle" }
        case "b":
          return { hold: { ms: 600, action: "session.interrupt" } }
        case "y":
          return { action: "switcher.open" }
        case "lb":
          return { action: "attention.prev", repeat: { delay: 450, every: 300 } }
        case "rb":
          return { action: "attention.next", repeat: { delay: 450, every: 300 } }
        case "view":
          return { action: "window.next" }
        case "menu":
          return { hold: { ms: 1200, action: "controller.pause", tapAction: "help.toggle" } }
        default:
          return undefined
      }
    case "answer":
      switch (control) {
        case "dpad-up":
          return { action: "answer.prev", repeat: { delay: 420, every: 170 } }
        case "dpad-down":
          return { action: "answer.next", repeat: { delay: 420, every: 170 } }
        case "dpad-left":
          return { action: "answer.prevField" }
        case "dpad-right":
          return { action: "answer.nextField" }
        case "a":
          return { action: "answer.select" }
        case "x":
          return { action: "dictate.toggle" }
        case "y":
          return { action: "answer.submit" }
        case "b":
          return { action: "answer.back" }
        default:
          return undefined
      }
    case "switcher":
      switch (control) {
        case "dpad-up":
          return { action: "switcher.prev", repeat: { delay: 400, every: 190 } }
        case "dpad-down":
          return { action: "switcher.next", repeat: { delay: 400, every: 190 } }
        case "a":
          return { action: "switcher.select" }
        case "b":
        case "y":
          return { action: "switcher.close" }
        default:
          return undefined
      }
    case "dictating":
      switch (control) {
        case "x":
          return { action: "dictate.toggle" }
        case "b":
          return { action: "dictate.cancel" }
        default:
          return undefined
      }
  }
}

export class BindingEngine {
  private readonly held = new Map<Control, Held>()

  private readonly options: BindingEngineOptions

  constructor(options: BindingEngineOptions) {
    this.options = options
  }

  handle(event: InputEvent) {
    if (event.pressed) this.press(event.control)
    else this.release(event.control)
  }

  releaseAll() {
    for (const control of Array.from(this.held.keys())) this.release(control)
  }

  dispose() {
    this.releaseAll()
  }

  private press(control: Control) {
    if (this.held.has(control)) return
    const binding = resolveBinding(this.options.mode(), control)
    if (!binding) return

    const entry: Held = { binding }
    this.held.set(control, entry)

    if ("hold" in binding) {
      const { ms, action, tapAction } = binding.hold
      entry.tapAction = tapAction
      entry.holdTimer = setTimeout(() => {
        entry.holdFired = true
        this.options.emit(action)
      }, ms)
      return
    }

    this.options.emit(binding.action)
    if (binding.repeat) {
      const { delay, every } = binding.repeat
      entry.repeatDelayTimer = setTimeout(() => {
        entry.repeatTimer = setInterval(() => this.options.emit(binding.action), every)
      }, delay)
    }
  }

  private release(control: Control) {
    const entry = this.held.get(control)
    if (!entry) return
    this.held.delete(control)
    if (entry.holdTimer) clearTimeout(entry.holdTimer)
    if (entry.repeatDelayTimer) clearTimeout(entry.repeatDelayTimer)
    if (entry.repeatTimer) clearInterval(entry.repeatTimer)

    if ("hold" in entry.binding && entry.binding.hold && !entry.holdFired) {
      if (entry.tapAction) this.options.emit(entry.tapAction)
    }
  }
}
