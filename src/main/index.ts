import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { BrowserWindow } from "electron"
import { Plugin, type IpcProvider } from "@opencode/plugin/gui/main"
import { ControllerBus, type ControllerState, type InputSource, type WindowMode } from "../contract"
import { BindingEngine } from "./engine"
import { LinuxJoystick, type InputEvent } from "./gamepad"
import { runHex, type HexAction } from "./hex"

function writeFileLog(logFile: string, level: string, message: string, detail?: string) {
  try {
    mkdirSync(dirname(logFile), { recursive: true })
    appendFileSync(logFile, `${new Date().toISOString()} [${level}] ${message}${detail ? ` ${detail}` : ""}\n`)
  } catch {
    // Logging must never break controller handling.
  }
}

function optionString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

/**
 * Picks the input source. `auto` keeps the live-tested Linux joystick reader when its device exists and uses the
 * cross-platform Gamepad API everywhere else (Windows, macOS, Linux without a js device).
 */
function chooseSource(requested: string | undefined, devicePath: string): InputSource {
  if (requested === "gamepad") return "gamepad"
  if (requested === "linux-js") return "linux-js"
  return process.platform === "linux" && existsSync(devicePath) ? "linux-js" : "gamepad"
}

type WindowState = {
  mode: WindowMode
  pendingQuestions: number
  tabs: number
}

export const main: Plugin.MainSetup = (ctx) => {
  const logFile = process.env.OPENCODE_XBOX_LOG ?? join(tmpdir(), "opencode", "xbox-controller.log")
  const devicePath =
    optionString(ctx.options.device) ?? process.env.OPENCODE_XBOX_DEVICE ?? "/dev/input/js0"
  const hexPath = optionString(ctx.options.hexPath) ?? process.env.OPENCODE_HEX_PATH ?? "hex"
  const source = chooseSource(optionString(ctx.options.input) ?? process.env.OPENCODE_XBOX_INPUT, devicePath)

  try {
    writeFileSync(logFile, "")
  } catch {
    // ignore
  }

  let connected = false
  let deviceName = source === "linux-js" ? devicePath : ""
  let enabled = true
  let provider: IpcProvider<typeof ControllerBus.spec>
  let joystick: LinuxJoystick | undefined
  let engine: BindingEngine | undefined
  const windowStates = new Map<number, WindowState>()

  const fileLog = (level: string, message: string, data?: Record<string, unknown>) => {
    const detail = data ? JSON.stringify(data) : undefined
    writeFileLog(logFile, level, message, detail)
  }

  const log = (level: "debug" | "info" | "warn" | "error", message: string, data?: Record<string, unknown>) => {
    fileLog(level, message, data)
    try {
      ctx.log.write(level, `xbox: ${message}`, data)
    } catch {
      // desktop log is best-effort
    }
  }

  const snapshot = (): ControllerState => ({
    connected,
    enabled,
    source,
    device: source === "linux-js" ? devicePath : "",
    driver: deviceName,
  })

  const focusedWindow = (): BrowserWindow | undefined => {
    const win = ctx.windows.focused()
    if (!win || win.isDestroyed() || !win.isFocused()) return undefined
    return win
  }

  const emitTo = (windowID: number, name: string, message = "") => {
    if (!provider) return
    provider.emit("action", { name, message }, windowID)
  }

  const cycleWindow = (currentID: number) => {
    const windows = ctx.windows.list().filter((win) => !win.isDestroyed())
    if (windows.length < 2) {
      emitTo(currentID, "notice.onlyWindow")
      log("info", "window.next ignored: only one window")
      return
    }
    const index = windows.findIndex((win) => win.id === currentID)
    const next = windows[(index + 1) % windows.length]
    if (!next || next.id === currentID) return
    next.focus()
    log("info", "window.next", { from: currentID, to: next.id, count: windows.length })
  }

  const dispatch = (action: string) => {
    if (!enabled) return

    if (action === "controller.pause") {
      enabled = false
      engine?.releaseAll()
      provider.changed()
      log("info", "controller paused by holding Menu")
      return
    }

    const win = focusedWindow()
    if (!win) return

    if (action === "window.next") {
      cycleWindow(win.id)
      return
    }

    emitTo(win.id, action)
    fileLog("debug", "emit action", {
      action,
      window: win.id,
      mode: windowStates.get(win.id)?.mode ?? "normal",
    })
  }

  engine = new BindingEngine({
    mode: () => {
      const win = focusedWindow()
      if (!win) return "normal"
      return windowStates.get(win.id)?.mode ?? "normal"
    },
    emit: dispatch,
  })

  const handleInput = (event: InputEvent) => {
    if (!enabled) return
    const win = focusedWindow()
    if (!win) {
      engine?.releaseAll()
      return
    }
    fileLog("debug", "input", { control: event.control, pressed: event.pressed, window: win.id })
    engine?.handle(event)
  }

  if (source === "linux-js") joystick = new LinuxJoystick(
    devicePath,
    handleInput,
    (nextConnected, name, detail) => {
      if (nextConnected === connected && name === deviceName) {
        if (!nextConnected) fileLog("debug", "gamepad still disconnected", { detail })
        return
      }
      const wasConnected = connected
      connected = nextConnected
      deviceName = name
      provider.changed()
      if (nextConnected) {
        log("info", "controller connected", { device: devicePath, name, detail, wasConnected })
      } else {
        log("warn", "controller disconnected", { device: devicePath, name, detail })
        engine?.releaseAll()
      }
    },
    (axis, value) => fileLog("debug", "unused axis", { axis, value }),
  )

  provider = ctx.provide(ControllerBus, {
    state: () => snapshot(),

    input: (input, caller) => {
      if (source !== "gamepad" || !enabled) return { ok: false }
      const win = focusedWindow()
      if (!win || win.id !== caller.window) {
        // Input from a window that lost focus only releases, so no control stays held.
        if (!input.pressed) engine?.handle({ control: input.control, pressed: false })
        return { ok: false }
      }
      fileLog("debug", "input", { control: input.control, pressed: input.pressed, window: win.id })
      engine?.handle({ control: input.control, pressed: input.pressed })
      return { ok: true }
    },

    padStatus: (input) => {
      if (source !== "gamepad") return { ok: false }
      if (input.connected === connected && input.name === deviceName) return { ok: true }
      connected = input.connected
      if (input.connected) deviceName = input.name
      else engine?.releaseAll()
      provider.changed()
      log(input.connected ? "info" : "warn", input.connected ? "controller connected" : "controller disconnected", {
        source,
        name: input.name,
      })
      return { ok: true }
    },

    reportState: (input, caller) => {
      const previous = windowStates.get(caller.window)?.mode
      windowStates.set(caller.window, {
        mode: input.mode as WindowMode,
        pendingQuestions: input.pendingQuestions,
        tabs: input.tabs,
      })
      if (previous !== input.mode) {
        fileLog("info", "window mode", {
          window: caller.window,
          from: previous ?? "normal",
          to: input.mode,
          pending: input.pendingQuestions,
          tabs: input.tabs,
        })
      }
      return { ok: true }
    },

    hex: async (input) => {
      const action = input.action as HexAction
      const result = await runHex(hexPath, action)
      log(result.ok ? "debug" : "warn", "hex command", {
        action,
        ok: result.ok,
        state: result.state,
        message: result.message,
      })
      return result
    },

    focusSelf: (_input, caller) => {
      const win = ctx.windows.get(caller.window)
      if (!win || win.isDestroyed()) return { ok: false }
      win.focus()
      win.webContents.focus()
      fileLog("debug", "focusSelf", { window: caller.window })
      return { ok: true }
    },

    setEnabled: (input) => {
      enabled = input.enabled
      if (!enabled) engine?.releaseAll()
      provider.changed()
      log("info", "controller enabled changed", { enabled })
      return snapshot()
    },

    log: (input) => {
      fileLog(input.level, `window: ${input.message}`, input.data ? { data: input.data } : undefined)
      return { ok: true }
    },
  })

  const offClose = ctx.windows.on("close", (win) => {
    windowStates.delete(win.id)
    fileLog("info", "window closed", { window: win.id })
  })

  joystick?.start()
  fileLog("info", "main setup complete", {
    source,
    platform: process.platform,
    device: devicePath,
    hex: hexPath,
    app: ctx.app.version,
    windows: ctx.windows.list().length,
  })

  return () => {
    offClose()
    joystick?.dispose()
    engine?.dispose()
    fileLog("info", "main cleanup complete")
  }
}
