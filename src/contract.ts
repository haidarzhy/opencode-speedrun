import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const WindowModeSchema = Schema.Literals(["normal", "answer", "switcher", "dictating"])
export type WindowMode = typeof WindowModeSchema.Type

export const HexActionSchema = Schema.Literals(["toggle", "start", "stop", "cancel", "status"])
export type HexAction = typeof HexActionSchema.Type

/** Normalized controller controls, whatever the input source. */
export const ControlSchema = Schema.Literals([
  "a",
  "b",
  "x",
  "y",
  "lb",
  "rb",
  "view",
  "menu",
  "l3",
  "r3",
  "lt",
  "rt",
  "dpad-up",
  "dpad-down",
  "dpad-left",
  "dpad-right",
])
export type Control = typeof ControlSchema.Type

/**
 * Where controller input comes from.
 * - `gamepad`: the browser Gamepad API in the focused window (Windows, macOS, Linux).
 * - `linux-js`: the Linux joystick device read by the main process (e.g. /dev/input/js0).
 */
export const InputSourceSchema = Schema.Literals(["gamepad", "linux-js"])
export type InputSource = typeof InputSourceSchema.Type

export const ControllerStateSchema = Schema.Struct({
  connected: Schema.Boolean,
  enabled: Schema.Boolean,
  source: InputSourceSchema,
  /** The device path for `linux-js`; empty for `gamepad`. */
  device: Schema.String,
  /** The controller's name as the OS reports it. */
  driver: Schema.String,
})

export type ControllerState = typeof ControllerStateSchema.Type

/** One typed bridge between the Electron main process and every OpenCode window. */
export const ControllerBus = Ipc.define({
  id: "xbox-controller.bus",
  state: ControllerStateSchema,
  methods: {
    /** Runs a Hex CLI command from the main process and returns a normalized result. */
    hex: {
      input: Schema.Struct({ action: HexActionSchema }),
      output: Schema.Struct({
        ok: Schema.Boolean,
        state: Schema.String,
        message: Schema.String,
        raw: Schema.String,
      }),
    },
    /** Focuses the calling BrowserWindow (used before dictation). */
    focusSelf: {
      output: Schema.Struct({ ok: Schema.Boolean }),
    },
    /** Tells main which input mode this window is in and what it currently shows. */
    reportState: {
      input: Schema.Struct({
        mode: WindowModeSchema,
        pendingQuestions: Schema.Number,
        tabs: Schema.Number,
      }),
      output: Schema.Struct({ ok: Schema.Boolean }),
    },
    /** A press or release from the focused window's Gamepad API reader (source `gamepad` only). */
    input: {
      input: Schema.Struct({ control: ControlSchema, pressed: Schema.Boolean }),
      output: Schema.Struct({ ok: Schema.Boolean }),
    },
    /** The focused window's Gamepad API reader found or lost a controller (source `gamepad` only). */
    padStatus: {
      input: Schema.Struct({ connected: Schema.Boolean, name: Schema.String }),
      output: Schema.Struct({ ok: Schema.Boolean }),
    },
    /** Enables or pauses controller handling from anywhere (e.g. command palette). */
    setEnabled: {
      input: Schema.Struct({ enabled: Schema.Boolean }),
      output: ControllerStateSchema,
    },
    /** Appends a line to the prototype log. */
    log: {
      input: Schema.Struct({
        level: Schema.Literals(["debug", "info", "warn", "error"]),
        message: Schema.String,
        data: Schema.String,
      }),
      output: Schema.Struct({ ok: Schema.Boolean }),
    },
  },
  events: {
    action: Schema.Struct({
      name: Schema.String,
      message: Schema.String,
    }),
  },
})

export type ActionEvent = { name: string; message: string }
