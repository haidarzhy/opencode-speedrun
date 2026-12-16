import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export type WindowMode = "normal" | "answer" | "switcher" | "dictating"
export type HexAction = "toggle" | "start" | "stop" | "cancel" | "status"

export const WindowModeSchema = Schema.Literals(["normal", "answer", "switcher", "dictating"])
export const HexActionSchema = Schema.Literals(["toggle", "start", "stop", "cancel", "status"])

export const ControllerStateSchema = Schema.Struct({
  connected: Schema.Boolean,
  enabled: Schema.Boolean,
  device: Schema.String,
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
