"use strict";
Object.defineProperties(exports, { __esModule: { value: true }, [Symbol.toStringTag]: { value: "Module" } });
const gui$1 = require("@opencode/plugin/gui");
const node_fs = require("node:fs");
const node_os = require("node:os");
const node_path = require("node:path");
const effect = require("effect");
const node_child_process = require("node:child_process");
const web = require("solid-js/web");
const solidJs = require("solid-js");
const WindowModeSchema = effect.Schema.Literals(["normal", "answer", "switcher", "dictating"]);
const HexActionSchema = effect.Schema.Literals(["toggle", "start", "stop", "cancel", "status"]);
const ControlSchema = effect.Schema.Literals([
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
  "dpad-right"
]);
const InputSourceSchema = effect.Schema.Literals(["gamepad", "linux-js"]);
const ControllerStateSchema = effect.Schema.Struct({
  connected: effect.Schema.Boolean,
  enabled: effect.Schema.Boolean,
  source: InputSourceSchema,
  /** The device path for `linux-js`; empty for `gamepad`. */
  device: effect.Schema.String,
  /** The controller's name as the OS reports it. */
  driver: effect.Schema.String
});
const ControllerBus = gui$1.Ipc.define({
  id: "xbox-controller.bus",
  state: ControllerStateSchema,
  methods: {
    /** Runs a Hex CLI command from the main process and returns a normalized result. */
    hex: {
      input: effect.Schema.Struct({ action: HexActionSchema }),
      output: effect.Schema.Struct({
        ok: effect.Schema.Boolean,
        state: effect.Schema.String,
        message: effect.Schema.String,
        raw: effect.Schema.String
      })
    },
    /** Focuses the calling BrowserWindow (used before dictation). */
    focusSelf: {
      output: effect.Schema.Struct({ ok: effect.Schema.Boolean })
    },
    /** Tells main which input mode this window is in and what it currently shows. */
    reportState: {
      input: effect.Schema.Struct({
        mode: WindowModeSchema,
        pendingQuestions: effect.Schema.Number,
        tabs: effect.Schema.Number
      }),
      output: effect.Schema.Struct({ ok: effect.Schema.Boolean })
    },
    /** A press or release from the focused window's Gamepad API reader (source `gamepad` only). */
    input: {
      input: effect.Schema.Struct({ control: ControlSchema, pressed: effect.Schema.Boolean }),
      output: effect.Schema.Struct({ ok: effect.Schema.Boolean })
    },
    /** The focused window's Gamepad API reader found or lost a controller (source `gamepad` only). */
    padStatus: {
      input: effect.Schema.Struct({ connected: effect.Schema.Boolean, name: effect.Schema.String }),
      output: effect.Schema.Struct({ ok: effect.Schema.Boolean })
    },
    /** Enables or pauses controller handling from anywhere (e.g. command palette). */
    setEnabled: {
      input: effect.Schema.Struct({ enabled: effect.Schema.Boolean }),
      output: ControllerStateSchema
    },
    /** Appends a line to the prototype log. */
    log: {
      input: effect.Schema.Struct({
        level: effect.Schema.Literals(["debug", "info", "warn", "error"]),
        message: effect.Schema.String,
        data: effect.Schema.String
      }),
      output: effect.Schema.Struct({ ok: effect.Schema.Boolean })
    }
  },
  events: {
    action: effect.Schema.Struct({
      name: effect.Schema.String,
      message: effect.Schema.String
    })
  }
});
function resolveBinding(mode, control) {
  switch (mode) {
    case "normal":
      switch (control) {
        case "dpad-left":
          return { action: "tab.prev", repeat: { delay: 420, every: 240 } };
        case "dpad-right":
          return { action: "tab.next", repeat: { delay: 420, every: 240 } };
        case "dpad-up":
          return { action: "scroll.line.up", repeat: { delay: 360, every: 75 } };
        case "dpad-down":
          return { action: "scroll.line.down", repeat: { delay: 360, every: 75 } };
        case "lt":
          return { action: "scroll.page.up", repeat: { delay: 450, every: 360 } };
        case "rt":
          return { action: "scroll.page.down", repeat: { delay: 450, every: 360 } };
        case "l3":
          return { action: "scroll.top" };
        case "r3":
          return { action: "scroll.bottom" };
        case "a":
          return { action: "answer.open" };
        case "x":
          return { action: "dictate.toggle" };
        case "b":
          return { hold: { ms: 600, action: "session.interrupt" } };
        case "y":
          return { action: "switcher.open" };
        case "lb":
          return { action: "attention.prev", repeat: { delay: 450, every: 300 } };
        case "rb":
          return { action: "attention.next", repeat: { delay: 450, every: 300 } };
        case "view":
          return { action: "window.next" };
        case "menu":
          return { hold: { ms: 1200, action: "controller.pause", tapAction: "help.toggle" } };
        default:
          return void 0;
      }
    case "answer":
      switch (control) {
        case "dpad-up":
          return { action: "answer.prev", repeat: { delay: 420, every: 170 } };
        case "dpad-down":
          return { action: "answer.next", repeat: { delay: 420, every: 170 } };
        case "dpad-left":
          return { action: "answer.prevField" };
        case "dpad-right":
          return { action: "answer.nextField" };
        case "a":
          return { action: "answer.select" };
        case "x":
          return { action: "dictate.toggle" };
        case "y":
          return { action: "answer.submit" };
        case "b":
          return { action: "answer.back" };
        default:
          return void 0;
      }
    case "switcher":
      switch (control) {
        case "dpad-up":
          return { action: "switcher.prev", repeat: { delay: 400, every: 190 } };
        case "dpad-down":
          return { action: "switcher.next", repeat: { delay: 400, every: 190 } };
        case "a":
          return { action: "switcher.select" };
        case "b":
        case "y":
          return { action: "switcher.close" };
        default:
          return void 0;
      }
    case "dictating":
      switch (control) {
        case "x":
          return { action: "dictate.toggle" };
        case "b":
          return { action: "dictate.cancel" };
        default:
          return void 0;
      }
  }
}
class BindingEngine {
  held = /* @__PURE__ */ new Map();
  options;
  constructor(options) {
    this.options = options;
  }
  handle(event) {
    if (event.pressed) this.press(event.control);
    else this.release(event.control);
  }
  releaseAll() {
    for (const control of Array.from(this.held.keys())) this.release(control);
  }
  dispose() {
    this.releaseAll();
  }
  press(control) {
    if (this.held.has(control)) return;
    const binding = resolveBinding(this.options.mode(), control);
    if (!binding) return;
    const entry = { binding };
    this.held.set(control, entry);
    if ("hold" in binding) {
      const { ms, action, tapAction } = binding.hold;
      entry.tapAction = tapAction;
      entry.holdTimer = setTimeout(() => {
        entry.holdFired = true;
        this.options.emit(action);
      }, ms);
      return;
    }
    this.options.emit(binding.action);
    if (binding.repeat) {
      const { delay, every } = binding.repeat;
      entry.repeatDelayTimer = setTimeout(() => {
        entry.repeatTimer = setInterval(() => this.options.emit(binding.action), every);
      }, delay);
    }
  }
  release(control) {
    const entry = this.held.get(control);
    if (!entry) return;
    this.held.delete(control);
    if (entry.holdTimer) clearTimeout(entry.holdTimer);
    if (entry.repeatDelayTimer) clearTimeout(entry.repeatDelayTimer);
    if (entry.repeatTimer) clearInterval(entry.repeatTimer);
    if ("hold" in entry.binding && entry.binding.hold && !entry.holdFired) {
      if (entry.tapAction) this.options.emit(entry.tapAction);
    }
  }
}
const BUTTONS$1 = {
  0: "a",
  1: "b",
  2: "x",
  3: "y",
  4: "lb",
  5: "rb",
  6: "view",
  7: "menu",
  9: "l3",
  10: "r3"
};
const HAT = 16384;
const TRIGGER_DOWN$1 = 0.5;
const TRIGGER_UP$1 = 0.3;
class LinuxJoystick {
  constructor(path, onEvent, onStatus, onUnknownAxis) {
    this.path = path;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.onUnknownAxis = onUnknownAxis;
  }
  path;
  onEvent;
  onStatus;
  onUnknownAxis;
  stream;
  buffer = Buffer.alloc(0);
  retry;
  disposed = false;
  buttons = /* @__PURE__ */ new Map();
  hatX;
  hatY;
  triggers = { lt: false, rt: false };
  warnedAxes = /* @__PURE__ */ new Set();
  start() {
    this.open();
  }
  dispose() {
    this.disposed = true;
    if (this.retry) clearTimeout(this.retry);
    this.retry = void 0;
    const stream = this.stream;
    this.stream = void 0;
    stream?.destroy();
  }
  deviceName() {
    try {
      const id = node_path.basename(this.path);
      return node_fs.readFileSync(`/sys/class/input/${id}/device/name`, "utf8").trim() || id;
    } catch {
      return this.path;
    }
  }
  open() {
    if (this.disposed) return;
    this.buffer = Buffer.alloc(0);
    if (!node_fs.existsSync(this.path)) {
      this.onStatus(false, this.deviceName(), "not present");
      this.scheduleRetry();
      return;
    }
    let stream;
    try {
      stream = node_fs.createReadStream(this.path, { highWaterMark: 64 });
    } catch (error) {
      this.onStatus(false, this.deviceName(), String(error));
      this.scheduleRetry();
      return;
    }
    this.stream = stream;
    const down = (detail) => {
      if (this.stream !== stream) return;
      this.stream = void 0;
      stream.destroy();
      this.resetState();
      this.onStatus(false, this.deviceName(), detail);
      this.scheduleRetry();
    };
    stream.on("open", () => {
      if (this.disposed) {
        stream.destroy();
        return;
      }
      this.resetState();
      this.onStatus(true, this.deviceName(), "connected");
    });
    stream.on("data", (chunk) => {
      if (this.disposed || this.stream !== stream) return;
      this.onData(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    stream.on("error", (error) => down(String(error)));
    stream.on("close", () => {
      if (!this.disposed) down("closed");
    });
    stream.on("end", () => {
      if (!this.disposed) down("ended");
    });
  }
  scheduleRetry() {
    if (this.disposed || this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = void 0;
      this.open();
    }, 2e3);
  }
  resetState() {
    this.buttons.clear();
    this.hatX = void 0;
    this.hatY = void 0;
    this.triggers = { lt: false, rt: false };
  }
  onData(chunk) {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    let offset = 0;
    while (this.buffer.length - offset >= 8) {
      const type = this.buffer[offset + 6];
      const number = this.buffer[offset + 7];
      const value = this.buffer.readInt16LE(offset + 4);
      offset += 8;
      if (type & 128) continue;
      if (type === 1) this.onButton(number, value);
      else if (type === 2) this.onAxis(number, value);
    }
    this.buffer = offset === 0 ? this.buffer : this.buffer.subarray(offset);
  }
  emit(control, pressed) {
    this.onEvent({ control, pressed });
  }
  onButton(number, value) {
    const control = BUTTONS$1[number];
    if (!control) return;
    const pressed = value === 1;
    if ((this.buttons.get(number) ?? false) === pressed) return;
    this.buttons.set(number, pressed);
    this.emit(control, pressed);
  }
  onAxis(number, value) {
    switch (number) {
      case 2:
      case 5: {
        const control = number === 2 ? "lt" : "rt";
        const normalized = (value + 32768) / 65535;
        const was = this.triggers[control];
        const next = was ? normalized > TRIGGER_UP$1 : normalized >= TRIGGER_DOWN$1;
        if (next !== was) {
          this.triggers[control] = next;
          this.emit(control, next);
        }
        return;
      }
      case 6: {
        const next = value < -HAT ? "dpad-left" : value > HAT ? "dpad-right" : void 0;
        if (next === this.hatX) return;
        if (this.hatX) this.emit(this.hatX, false);
        this.hatX = next;
        if (next) this.emit(next, true);
        return;
      }
      case 7: {
        const next = value < -HAT ? "dpad-up" : value > HAT ? "dpad-down" : void 0;
        if (next === this.hatY) return;
        if (this.hatY) this.emit(this.hatY, false);
        this.hatY = next;
        if (next) this.emit(next, true);
        return;
      }
      default: {
        if (!this.warnedAxes.has(number)) {
          this.warnedAxes.add(number);
          this.onUnknownAxis?.(number, value);
        }
      }
    }
  }
}
function argsFor(action) {
  if (action === "status") return ["status", "--json"];
  return ["dictation", action, "--json"];
}
function parse(raw, action) {
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return { state: "unknown", message: raw.trim().slice(0, 300) };
  }
  if (action === "status") {
    const capture = json?.capture;
    const captureState = String(capture?.state ?? "unknown");
    const pending = Number(capture?.pending_jobs ?? 0);
    const state2 = captureState === "recording" ? "recording" : pending > 0 ? "transcribing" : captureState;
    return { state: state2, message: `capture=${captureState} pending=${pending}` };
  }
  const message = String(json?.message ?? json?.status ?? "");
  const lowered = message.toLowerCase();
  const state = lowered.includes("start") ? "recording" : lowered.includes("stop") || lowered.includes("cancel") ? "stopped" : "unknown";
  return { state, message };
}
function runHex(hexPath, action) {
  const args = argsFor(action);
  return new Promise((resolve) => {
    node_child_process.execFile(hexPath, args, { timeout: 6e3, maxBuffer: 256 * 1024 }, (error, stdout, stderr) => {
      const raw = `${stdout ?? ""}${stderr ? `
${stderr}` : ""}`.trim();
      if (error) {
        const missing = error.code === "ENOENT";
        resolve({
          ok: false,
          state: "error",
          message: missing ? `Hex CLI not found at "${hexPath}". Install Hex or set the plugin's hexPath option.` : error.message || `hex exited with an error`,
          raw: raw.slice(0, 2e3)
        });
        return;
      }
      const parsed = parse(raw, action);
      resolve({ ok: true, state: parsed.state, message: parsed.message, raw: raw.slice(0, 2e3) });
    });
  });
}
function writeFileLog(logFile, level, message, detail) {
  try {
    node_fs.mkdirSync(node_path.dirname(logFile), { recursive: true });
    node_fs.appendFileSync(logFile, `${(/* @__PURE__ */ new Date()).toISOString()} [${level}] ${message}${detail ? ` ${detail}` : ""}
`);
  } catch {
  }
}
function optionString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : void 0;
}
function chooseSource(requested, devicePath) {
  if (requested === "gamepad") return "gamepad";
  if (requested === "linux-js") return "linux-js";
  return process.platform === "linux" && node_fs.existsSync(devicePath) ? "linux-js" : "gamepad";
}
const main = (ctx) => {
  const logFile = process.env.OPENCODE_XBOX_LOG ?? node_path.join(node_os.tmpdir(), "opencode", "xbox-controller.log");
  const devicePath = optionString(ctx.options.device) ?? process.env.OPENCODE_XBOX_DEVICE ?? "/dev/input/js0";
  const hexPath = optionString(ctx.options.hexPath) ?? process.env.OPENCODE_HEX_PATH ?? "hex";
  const source = chooseSource(optionString(ctx.options.input) ?? process.env.OPENCODE_XBOX_INPUT, devicePath);
  try {
    node_fs.writeFileSync(logFile, "");
  } catch {
  }
  let connected = false;
  let deviceName = source === "linux-js" ? devicePath : "";
  let enabled = true;
  let provider;
  let joystick;
  let engine;
  const windowStates = /* @__PURE__ */ new Map();
  const fileLog = (level, message, data) => {
    const detail = data ? JSON.stringify(data) : void 0;
    writeFileLog(logFile, level, message, detail);
  };
  const log = (level, message, data) => {
    fileLog(level, message, data);
    try {
      ctx.log.write(level, `xbox: ${message}`, data);
    } catch {
    }
  };
  const snapshot = () => ({
    connected,
    enabled,
    source,
    device: source === "linux-js" ? devicePath : "",
    driver: deviceName
  });
  const focusedWindow = () => {
    const win = ctx.windows.focused();
    if (!win || win.isDestroyed() || !win.isFocused()) return void 0;
    return win;
  };
  const emitTo = (windowID, name, message = "") => {
    if (!provider) return;
    provider.emit("action", { name, message }, windowID);
  };
  const cycleWindow = (currentID) => {
    const windows = ctx.windows.list().filter((win) => !win.isDestroyed());
    if (windows.length < 2) {
      emitTo(currentID, "notice.onlyWindow");
      log("info", "window.next ignored: only one window");
      return;
    }
    const index = windows.findIndex((win) => win.id === currentID);
    const next = windows[(index + 1) % windows.length];
    if (!next || next.id === currentID) return;
    next.focus();
    log("info", "window.next", { from: currentID, to: next.id, count: windows.length });
  };
  const dispatch = (action) => {
    if (!enabled) return;
    if (action === "controller.pause") {
      enabled = false;
      engine?.releaseAll();
      provider.changed();
      log("info", "controller paused by holding Menu");
      return;
    }
    const win = focusedWindow();
    if (!win) return;
    if (action === "window.next") {
      cycleWindow(win.id);
      return;
    }
    emitTo(win.id, action);
    fileLog("debug", "emit action", {
      action,
      window: win.id,
      mode: windowStates.get(win.id)?.mode ?? "normal"
    });
  };
  engine = new BindingEngine({
    mode: () => {
      const win = focusedWindow();
      if (!win) return "normal";
      return windowStates.get(win.id)?.mode ?? "normal";
    },
    emit: dispatch
  });
  const handleInput = (event) => {
    if (!enabled) return;
    const win = focusedWindow();
    if (!win) {
      engine?.releaseAll();
      return;
    }
    fileLog("debug", "input", { control: event.control, pressed: event.pressed, window: win.id });
    engine?.handle(event);
  };
  if (source === "linux-js") joystick = new LinuxJoystick(
    devicePath,
    handleInput,
    (nextConnected, name, detail) => {
      if (nextConnected === connected && name === deviceName) {
        if (!nextConnected) fileLog("debug", "gamepad still disconnected", { detail });
        return;
      }
      const wasConnected = connected;
      connected = nextConnected;
      deviceName = name;
      provider.changed();
      if (nextConnected) {
        log("info", "controller connected", { device: devicePath, name, detail, wasConnected });
      } else {
        log("warn", "controller disconnected", { device: devicePath, name, detail });
        engine?.releaseAll();
      }
    },
    (axis, value) => fileLog("debug", "unused axis", { axis, value })
  );
  provider = ctx.provide(ControllerBus, {
    state: () => snapshot(),
    input: (input, caller) => {
      if (source !== "gamepad" || !enabled) return { ok: false };
      const win = focusedWindow();
      if (!win || win.id !== caller.window) {
        if (!input.pressed) engine?.handle({ control: input.control, pressed: false });
        return { ok: false };
      }
      fileLog("debug", "input", { control: input.control, pressed: input.pressed, window: win.id });
      engine?.handle({ control: input.control, pressed: input.pressed });
      return { ok: true };
    },
    padStatus: (input) => {
      if (source !== "gamepad") return { ok: false };
      if (input.connected === connected && input.name === deviceName) return { ok: true };
      connected = input.connected;
      if (input.connected) deviceName = input.name;
      else engine?.releaseAll();
      provider.changed();
      log(input.connected ? "info" : "warn", input.connected ? "controller connected" : "controller disconnected", {
        source,
        name: input.name
      });
      return { ok: true };
    },
    reportState: (input, caller) => {
      const previous = windowStates.get(caller.window)?.mode;
      windowStates.set(caller.window, {
        mode: input.mode,
        pendingQuestions: input.pendingQuestions,
        tabs: input.tabs
      });
      if (previous !== input.mode) {
        fileLog("info", "window mode", {
          window: caller.window,
          from: previous ?? "normal",
          to: input.mode,
          pending: input.pendingQuestions,
          tabs: input.tabs
        });
      }
      return { ok: true };
    },
    hex: async (input) => {
      const action = input.action;
      const result = await runHex(hexPath, action);
      log(result.ok ? "debug" : "warn", "hex command", {
        action,
        ok: result.ok,
        state: result.state,
        message: result.message
      });
      return result;
    },
    focusSelf: (_input, caller) => {
      const win = ctx.windows.get(caller.window);
      if (!win || win.isDestroyed()) return { ok: false };
      win.focus();
      win.webContents.focus();
      fileLog("debug", "focusSelf", { window: caller.window });
      return { ok: true };
    },
    setEnabled: (input) => {
      enabled = input.enabled;
      if (!enabled) engine?.releaseAll();
      provider.changed();
      log("info", "controller enabled changed", { enabled });
      return snapshot();
    },
    log: (input) => {
      fileLog(input.level, `window: ${input.message}`, input.data ? { data: input.data } : void 0);
      return { ok: true };
    }
  });
  const offClose = ctx.windows.on("close", (win) => {
    windowStates.delete(win.id);
    fileLog("info", "window closed", { window: win.id });
  });
  joystick?.start();
  fileLog("info", "main setup complete", {
    source,
    platform: process.platform,
    device: devicePath,
    hex: hexPath,
    app: ctx.app.version,
    windows: ctx.windows.list().length
  });
  return () => {
    offClose();
    joystick?.dispose();
    engine?.dispose();
    fileLog("info", "main cleanup complete");
  };
};
const SUPPORTED_TYPES = /* @__PURE__ */ new Set(["string", "number", "integer", "boolean", "multiselect"]);
function answerableFields(form) {
  return (form.fields ?? []).filter((field) => {
    if (!field || field.hidden) return false;
    if (field.type === "external") return false;
    if (!SUPPORTED_TYPES.has(field.type)) return false;
    return true;
  });
}
function hasOptions(field) {
  return (field.options?.length ?? 0) > 0 || field.type === "boolean" && !(field.options?.length ?? 0);
}
function rowsFor(field, _state) {
  const options = field.options ?? [];
  if (field.type === "boolean" && options.length === 0) {
    return [
      { kind: "option", value: true, label: "Yes" },
      { kind: "option", value: false, label: "No" }
    ];
  }
  if (options.length > 0) {
    const rows = options.map((option) => ({
      kind: "option",
      value: option.value,
      label: option.label,
      description: option.description
    }));
    if (field.custom) rows.push({ kind: "custom", label: "Type your own answer…" });
    return rows;
  }
  return [
    {
      kind: "custom",
      label: field.type === "number" || field.type === "integer" ? "Enter a number…" : "Type your answer…"
    }
  ];
}
function isRowChecked(row, field, state) {
  const key = field.key;
  if (row.kind === "custom") {
    if (hasOptions(field)) return !!state.customChoice[key];
    return true;
  }
  if (field.type === "multiselect") {
    const current = state.values[key];
    return Array.isArray(current) && current.includes(String(row.value));
  }
  if (state.customChoice[key]) return false;
  return state.values[key] === row.value;
}
function initialRowIndex(field, state) {
  if (!field) return 0;
  const rows = rowsFor(field);
  const index = rows.findIndex((row) => isRowChecked(row, field, state));
  return index >= 0 ? index : 0;
}
function initAnswerState(form) {
  const fields = answerableFields(form);
  const values = {};
  const customChoice = {};
  const customText = {};
  for (const field of fields) {
    const key = field.key;
    customText[key] = "";
    if (field.type === "boolean" && !(field.options?.length ?? 0)) {
      if (typeof field.default === "boolean") values[key] = field.default;
      continue;
    }
    if (field.type === "multiselect") {
      values[key] = Array.isArray(field.default) ? [...field.default] : [];
      continue;
    }
    if ((field.options?.length ?? 0) > 0) {
      if (typeof field.default === "string" && field.options.some((option) => option.value === field.default)) {
        values[key] = field.default;
      } else if (typeof field.default === "string" && field.default) {
        customChoice[key] = true;
        customText[key] = field.default;
      }
      continue;
    }
    if (field.default !== void 0) {
      customText[key] = Array.isArray(field.default) ? field.default.join(", ") : String(field.default);
    }
  }
  const state = {
    form,
    fields,
    fieldIndex: 0,
    rowIndex: 0,
    values,
    customChoice,
    customText,
    editing: false,
    error: "",
    busy: false
  };
  state.rowIndex = initialRowIndex(fields[0], state);
  return state;
}
function moveRow(state, delta) {
  const field = state.fields[state.fieldIndex];
  if (!field) return state;
  const rows = rowsFor(field);
  if (rows.length < 2) return state;
  const rowIndex = (state.rowIndex + delta + rows.length) % rows.length;
  return { ...state, rowIndex, editing: false, error: "" };
}
function moveField(state, delta) {
  if (state.fields.length < 2) return state;
  const fieldIndex = (state.fieldIndex + delta + state.fields.length) % state.fields.length;
  const next = { ...state, fieldIndex, editing: false, error: "" };
  next.rowIndex = initialRowIndex(state.fields[fieldIndex], next);
  return next;
}
function applySelect(state) {
  const field = state.fields[state.fieldIndex];
  if (!field) return state;
  const rows = rowsFor(field);
  const row = rows[state.rowIndex] ?? rows[0];
  if (!row) return state;
  if (row.kind === "custom") {
    return {
      ...state,
      editing: true,
      customChoice: field.options?.length ? { ...state.customChoice, [field.key]: true } : state.customChoice,
      error: ""
    };
  }
  const key = field.key;
  if (field.type === "multiselect") {
    const current = Array.isArray(state.values[key]) ? [...state.values[key]] : [];
    const value = String(row.value);
    const next2 = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    return {
      ...state,
      values: { ...state.values, [key]: next2 },
      editing: false,
      error: ""
    };
  }
  let next = {
    ...state,
    values: { ...state.values, [key]: row.value },
    customChoice: { ...state.customChoice, [key]: false },
    editing: false,
    error: ""
  };
  if (next.fieldIndex < next.fields.length - 1) {
    next = { ...next, fieldIndex: next.fieldIndex + 1, rowIndex: 0 };
    next.rowIndex = initialRowIndex(next.fields[next.fieldIndex], next);
  }
  return next;
}
function selectRow(state, rowIndex) {
  const withRow = { ...state, rowIndex };
  const field = state.fields[state.fieldIndex];
  if (!field) return withRow;
  const row = rowsFor(field)[rowIndex];
  if (!row) return withRow;
  if (row.kind === "custom") {
    return {
      ...withRow,
      editing: true,
      customChoice: field.options?.length ? { ...state.customChoice, [field.key]: true } : state.customChoice,
      error: ""
    };
  }
  return applySelect(withRow);
}
function setCustomText(state, text) {
  const field = state.fields[state.fieldIndex];
  if (!field) return state;
  const withOptions = (field.options?.length ?? 0) > 0;
  return {
    ...state,
    customText: { ...state.customText, [field.key]: text },
    customChoice: withOptions ? { ...state.customChoice, [field.key]: true } : state.customChoice,
    editing: true,
    error: ""
  };
}
function setCustomEditing(state) {
  const field = state.fields[state.fieldIndex];
  if (!field) return state;
  const withOptions = (field.options?.length ?? 0) > 0;
  return {
    ...state,
    editing: true,
    customChoice: withOptions ? { ...state.customChoice, [field.key]: true } : state.customChoice,
    error: ""
  };
}
function effectiveValue(field, state) {
  const key = field.key;
  if (field.type === "boolean" && !(field.options?.length ?? 0)) {
    return typeof state.values[key] === "boolean" ? state.values[key] : void 0;
  }
  if (field.type === "multiselect") {
    const base = Array.isArray(state.values[key]) ? [...state.values[key]] : [];
    if (field.custom && state.customChoice[key]) {
      const extra = (state.customText[key] ?? "").trim();
      if (extra) base.push(extra);
    }
    return base;
  }
  if ((field.options?.length ?? 0) > 0) {
    if (state.customChoice[key]) {
      const text2 = (state.customText[key] ?? "").trim();
      return text2 ? text2 : void 0;
    }
    return state.values[key];
  }
  const text = (state.customText[key] ?? "").trim();
  if (!text) return void 0;
  if (field.type === "number" || field.type === "integer") {
    const number = Number(text);
    if (!Number.isFinite(number)) return void 0;
    return field.type === "integer" ? Math.trunc(number) : number;
  }
  return text;
}
function buildAnswer(state) {
  const answer = {};
  for (const field of state.fields) {
    const label = field.title || field.key;
    if (field.type === "multiselect") {
      const base = Array.isArray(state.values[field.key]) ? [...state.values[field.key]] : [];
      if (base.length > 0 || field.custom && state.customChoice[field.key] && (state.customText[field.key] ?? "").trim()) {
        answer[field.key] = effectiveValue(field, state);
      }
      if (field.required && (!Array.isArray(answer[field.key]) || answer[field.key].length === 0)) {
        return { error: `Please answer: ${label}` };
      }
      continue;
    }
    if (field.type === "boolean" && !(field.options?.length ?? 0)) {
      if (typeof state.values[field.key] === "boolean") answer[field.key] = state.values[field.key];
      else if (field.required) return { error: `Please answer: ${label}` };
      continue;
    }
    if ((field.options?.length ?? 0) === 0) {
      const text = (state.customText[field.key] ?? "").trim();
      if (!text) {
        if (field.required) return { error: `Please answer: ${label}` };
        continue;
      }
      if (field.type === "number" || field.type === "integer") {
        const number = Number(text);
        if (!Number.isFinite(number)) return { error: `Enter a number for: ${label}` };
        answer[field.key] = field.type === "integer" ? Math.trunc(number) : number;
      } else {
        answer[field.key] = text;
      }
      continue;
    }
    const value = effectiveValue(field, state);
    if (value === void 0 || typeof value === "string" && value.trim() === "") {
      if (field.required) return { error: `Please answer: ${label}` };
      continue;
    }
    answer[field.key] = value;
  }
  if (state.fields.length > 0 && Object.keys(answer).length === 0) {
    return { error: "Select or type at least one answer before submitting." };
  }
  return { answer };
}
const BUTTONS = [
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
  [15, "dpad-right"]
];
const TRIGGERS = [
  [6, "lt"],
  [7, "rt"]
];
const TRIGGER_DOWN = 0.5;
const TRIGGER_UP = 0.3;
function diffPad(snapshot, held) {
  const edges = [];
  const set = (control, next) => {
    if (held.has(control) === next) return;
    if (next) held.add(control);
    else held.delete(control);
    edges.push({ control, pressed: next });
  };
  for (const [index, control] of BUTTONS) {
    set(control, !!snapshot.buttons[index]?.pressed);
  }
  for (const [index, control] of TRIGGERS) {
    const value = snapshot.buttons[index]?.value ?? 0;
    set(control, held.has(control) ? value > TRIGGER_UP : value >= TRIGGER_DOWN);
  }
  return edges;
}
function releaseAll(held) {
  const edges = Array.from(held, (control) => ({ control, pressed: false }));
  held.clear();
  return edges;
}
function pickPad() {
  const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
  let fallback;
  for (const pad of pads) {
    if (!pad || !pad.connected || pad.buttons.length < 16) continue;
    if (pad.mapping === "standard") return pad;
    fallback ??= pad;
  }
  return fallback;
}
function startPadPoller(options) {
  const held = /* @__PURE__ */ new Set();
  let lastStatus = "";
  let wasFocused = false;
  const status = (connected, name) => {
    const key = `${connected}
${name}`;
    if (key === lastStatus) return;
    lastStatus = key;
    options.onStatus(connected, name);
  };
  const flush = () => {
    for (const edge of releaseAll(held)) options.onEdge(edge);
  };
  const tick = () => {
    const focused = document.hasFocus() && document.visibilityState === "visible";
    if (!focused || !options.active()) {
      if (wasFocused) flush();
      wasFocused = false;
      return;
    }
    wasFocused = true;
    const pad = pickPad();
    if (!pad) {
      flush();
      status(false, "");
      return;
    }
    status(true, pad.id);
    for (const edge of diffPad(pad, held)) options.onEdge(edge);
  };
  const timer = setInterval(tick, 16);
  const onBlur = () => flush();
  window.addEventListener("blur", onBlur);
  return () => {
    clearInterval(timer);
    window.removeEventListener("blur", onBlur);
    flush();
  };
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
  "aside"
].join(",");
function describe(el) {
  if (!(el instanceof HTMLElement)) return void 0;
  const style = getComputedStyle(el);
  const overflowY = style.overflowY;
  if (overflowY !== "auto" && overflowY !== "scroll" && overflowY !== "overlay") return void 0;
  if (el.scrollHeight <= el.clientHeight + 24) return void 0;
  if (el.matches("textarea, input, [contenteditable='true']")) return void 0;
  const rect = el.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return void 0;
  if (style.visibility === "hidden" || style.display === "none") return void 0;
  if (el.closest(EXCLUDE_SELECTOR)) return void 0;
  const messages = el.querySelectorAll(
    '[data-message-id], [data-timeline-row], [data-component="markdown"]'
  ).length;
  let score = rect.width * rect.height / 1e3;
  score += messages * 450;
  if (el.closest("main")) score += 600;
  if (rect.width < 300) score -= 2e3;
  if (rect.height < 150) score -= 1500;
  if (rect.left < 0 || rect.top < 0) score -= 200;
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
    score: Math.round(score)
  };
}
function scrollCandidates() {
  const result = [];
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const info = describe(el);
    if (info) result.push(info);
  }
  return result.sort((a, b) => b.score - a.score).slice(0, 12);
}
function findScrollContainer() {
  let best;
  let bestScore = 250;
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const info = describe(el);
    if (!info || info.score <= bestScore) continue;
    if (!(el instanceof HTMLElement)) continue;
    best = el;
    bestScore = info.score;
  }
  return best;
}
function scrollTimeline(kind) {
  const container = findScrollContainer();
  if (!container) {
    return {
      ok: false,
      error: "No scrollable timeline container found",
      candidates: scrollCandidates()
    };
  }
  const page = Math.max(200, Math.round(container.clientHeight * 0.85));
  const line = 72;
  switch (kind) {
    case "line.up":
      container.scrollBy({ top: -line, behavior: "auto" });
      break;
    case "line.down":
      container.scrollBy({ top: line, behavior: "auto" });
      break;
    case "page.up":
      container.scrollBy({ top: -page, behavior: "auto" });
      break;
    case "page.down":
      container.scrollBy({ top: page, behavior: "auto" });
      break;
    case "top":
      container.scrollTo({ top: 0, behavior: "auto" });
      break;
    case "bottom":
      container.scrollTo({ top: container.scrollHeight, behavior: "auto" });
      break;
  }
  return {
    ok: true,
    top: Math.round(container.scrollTop),
    max: Math.round(container.scrollHeight - container.clientHeight),
    target: `${container.tagName.toLowerCase()}#${container.id || "-"}.${String(container.className || "-").slice(0, 48)}`
  };
}
const WINDOW_CSS = `
.xb-hud-wrap {
  display: flex;
  justify-content: center;
  padding: 2px 10px 6px;
  pointer-events: none;
}
.xb-hud {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px 9px;
  max-width: 100%;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(151, 201, 61, 0.3);
  background: rgba(18, 24, 18, 0.94);
  color: #eef3ea;
  font: 500 11.5px/1.3 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
}
.xb-hud.xb-paused { border-color: rgba(226, 163, 51, 0.55); }
.xb-hud.xb-offline { opacity: 0.72; }
.xb-brand {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #c9e7a4;
}
.xb-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9aa69a;
  display: inline-block;
}
.xb-dot.xb-on { background: #97c93d; box-shadow: 0 0 0 2px rgba(151, 201, 61, 0.16); }
.xb-dot.xb-busy { background: #e2a333; animation: xb-pulse 1s ease-in-out infinite; }
.xb-dot.xb-err { background: #e07a6e; }
@keyframes xb-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
.xb-mode {
  padding: 2px 7px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.08em;
  background: #2a3628;
  color: #dff0c8;
}
.xb-mode.xb-mode-answer { background: #7a4a00; color: #ffe4b5; }
.xb-mode.xb-mode-switcher { background: #1e4b6b; color: #d9edff; }
.xb-mode.xb-mode-dictating { background: #134d68; color: #d9f2ff; }
.xb-mode.xb-mode-paused { background: #5b3a10; color: #ffdfaa; }
.xb-mode.xb-mode-offline { background: #333b33; color: #b9c3b6; }
.xb-hint { color: #b6c2b1; white-space: nowrap; }
.xb-hint b { color: #f3f7ee; font-weight: 700; }
.xb-hint + .xb-hint::before { content: "·"; margin-right: 7px; color: #657363; }
.xb-pending {
  padding: 2px 7px;
  border-radius: 999px;
  background: #b56c00;
  color: #fff5e2;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.06em;
}
.xb-answer {
  display: flex;
  flex-direction: column;
  gap: 11px;
  min-width: min(520px, 62vw);
  font: 500 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--text, #1d241c);
}
.xb-answer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.62;
}
.xb-question-title { font-size: 16px; font-weight: 720; line-height: 1.3; letter-spacing: -0.01em; }
.xb-question-desc { margin-top: -5px; opacity: 0.72; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
.xb-options { display: flex; flex-direction: column; gap: 7px; }
.xb-option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.xb-option.xb-active {
  border-color: #3f972f;
  background: color-mix(in srgb, #3f972f 9%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, #3f972f 30%, transparent);
}
.xb-option.xb-checked { background: color-mix(in srgb, #3f972f 14%, transparent); }
.xb-mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  opacity: 0.6;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
.xb-mark.xb-square { border-radius: 4px; }
.xb-mark.xb-on { opacity: 1; border-color: #2f8622; background: #2f8622; color: #fff; }
.xb-option-body { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
.xb-option-label { font-weight: 640; font-size: 13px; line-height: 1.35; }
.xb-option-desc { opacity: 0.68; font-size: 12px; line-height: 1.4; }
.xb-custom-input {
  width: 100%;
  margin-top: 4px;
  padding: 6px 8px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 4%, transparent);
  color: inherit;
  font: 500 13px/1.35 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  outline: none;
}
.xb-custom-input:focus { border-color: #3f972f; box-shadow: 0 0 0 1px #3f972f; }
.xb-custom-input::placeholder { color: currentColor; opacity: 0.45; }
.xb-answer-error { color: #b4382b; font-size: 12px; font-weight: 600; }
.xb-answer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: 11.5px;
  line-height: 1.4;
  opacity: 0.82;
}
.xb-answer-keys { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.xb-key {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.xb-key kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  padding: 1px 5px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  border-bottom-width: 2px;
  border-radius: 4px;
  font: 700 9.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.xb-answer-actions { display: flex; gap: 7px; }
.xb-btn {
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font: 650 11.5px/1.2 ui-sans-serif, system-ui, sans-serif;
  cursor: pointer;
}
.xb-btn.xb-primary { background: #2f8622; border-color: #2f8622; color: #fff; }
.xb-btn:disabled { opacity: 0.5; cursor: default; }
.xb-switcher { display: flex; flex-direction: column; gap: 5px; min-width: min(460px, 58vw); }
.xb-switch-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: 550 13px/1.35 ui-sans-serif, system-ui, sans-serif;
}
.xb-switch-row.xb-active { border-color: #3f972f; background: color-mix(in srgb, #3f972f 10%, transparent); }
.xb-switch-index {
  flex: none;
  width: 20px;
  font: 700 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  opacity: 0.55;
}
.xb-switch-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xb-switch-current {
  flex: none;
  padding: 1px 6px;
  border-radius: 99px;
  background: color-mix(in srgb, #3f972f 18%, transparent);
  color: #2f7c24;
  font: 700 9px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.05em;
}
`;
var _tmpl$ = /* @__PURE__ */ web.template(`<style>`), _tmpl$2 = /* @__PURE__ */ web.template(`<span class=xb-hint>Run <b>Xbox controller: Enable / pause controller</b> from the command palette to resume`), _tmpl$3 = /* @__PURE__ */ web.template(`<b>`), _tmpl$4 = /* @__PURE__ */ web.template(`<span class=xb-hint>`), _tmpl$5 = /* @__PURE__ */ web.template(`<span class=xb-pending> PENDING`), _tmpl$6 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>A</b> answer`), _tmpl$7 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>A</b> prompt`), _tmpl$8 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>X</b> dictate`), _tmpl$9 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>D-pad</b> tabs / scroll`), _tmpl$0 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>Y</b> switcher`), _tmpl$1 = /* @__PURE__ */ web.template(`<span class=xb-hint>hold <b>B</b> stop`), _tmpl$10 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>D-pad</b> move`), _tmpl$11 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>A</b> select`), _tmpl$12 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>Y</b> submit`), _tmpl$13 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>X</b> dictate custom`), _tmpl$14 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>B</b> back`), _tmpl$15 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>D-pad</b> choose`), _tmpl$16 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>A</b> switch`), _tmpl$17 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>B</b> close`), _tmpl$18 = /* @__PURE__ */ web.template(`<span class=xb-hint>Transcribing… keep this window focused`), _tmpl$19 = /* @__PURE__ */ web.template(`<div class=xb-hud-wrap><div><span></span><span class=xb-brand>XBOX</span><span>`), _tmpl$20 = /* @__PURE__ */ web.template(`<b>press any button`), _tmpl$21 = /* @__PURE__ */ web.template(`<span class=xb-hint><b>● REC</b> · <b>X</b> stop &amp; paste · <b>B</b> cancel`), _tmpl$22 = /* @__PURE__ */ web.template(`<div class=xb-answer-error>`), _tmpl$23 = /* @__PURE__ */ web.template(`<div class=xb-answer><div class=xb-answer-top><span></span><span></span></div><div class=xb-options>`), _tmpl$24 = /* @__PURE__ */ web.template(`<div class=xb-answer-footer><div class=xb-answer-keys><span class=xb-key><kbd>▲▼</kbd> move</span><span class=xb-key><kbd>◀▶</kbd> question</span><span class=xb-key><kbd>A</kbd> select</span><span class=xb-key><kbd>X</kbd> dictate</span><span class=xb-key><kbd>Y</kbd> submit</span><span class=xb-key><kbd>B</kbd> back</span></div><div class=xb-answer-actions><button type=button class=xb-btn>Back</button><button type=button class="xb-btn xb-primary">`), _tmpl$25 = /* @__PURE__ */ web.template(`<div class=xb-question-title>`), _tmpl$26 = /* @__PURE__ */ web.template(`<div class=xb-question-desc>`), _tmpl$27 = /* @__PURE__ */ web.template(`<span class=xb-option-label>`), _tmpl$28 = /* @__PURE__ */ web.template(`<input class=xb-custom-input type=text>`), _tmpl$29 = /* @__PURE__ */ web.template(`<div><span></span><span class=xb-option-body>`), _tmpl$30 = /* @__PURE__ */ web.template(`<span class=xb-option-desc>`), _tmpl$31 = /* @__PURE__ */ web.template(`<div class=xb-switcher>`), _tmpl$32 = /* @__PURE__ */ web.template(`<div class=xb-answer-footer><div class=xb-answer-keys><span class=xb-key><kbd>▲▼</kbd> choose</span><span class=xb-key><kbd>A</kbd> switch</span><span class=xb-key><kbd>B</kbd> close</span></div><div class=xb-answer-actions><button type=button class=xb-btn>Close`), _tmpl$33 = /* @__PURE__ */ web.template(`<span class=xb-switch-current>CURRENT`), _tmpl$34 = /* @__PURE__ */ web.template(`<button type=button><span class=xb-switch-index></span><span class=xb-switch-title>`);
function Hud(props) {
  const ctrl = () => props.state();
  const online = () => !!ctrl()?.connected;
  const paused = () => !!ctrl() && ctrl()?.enabled === false;
  const show = () => paused() || props.mode() !== "normal" || online();
  const badge = () => {
    if (paused()) return "PAUSED";
    if (!online()) return "OFFLINE";
    return props.mode().toUpperCase();
  };
  const dotClass = () => {
    if (!online()) return "xb-dot xb-err";
    if (props.mode() === "dictating" && props.phase() === "finishing") return "xb-dot xb-busy";
    return "xb-dot xb-on";
  };
  return [(() => {
    var _el$ = _tmpl$();
    web.insert(_el$, WINDOW_CSS);
    return _el$;
  })(), web.createComponent(solidJs.Show, {
    get when() {
      return show();
    },
    get children() {
      var _el$2 = _tmpl$19(), _el$3 = _el$2.firstChild, _el$4 = _el$3.firstChild, _el$5 = _el$4.nextSibling, _el$6 = _el$5.nextSibling;
      web.insert(_el$6, badge);
      web.insert(_el$3, web.createComponent(solidJs.Show, {
        get when() {
          return paused();
        },
        get children() {
          return _tmpl$2();
        }
      }), null);
      web.insert(_el$3, web.createComponent(solidJs.Show, {
        get when() {
          return web.memo(() => !!!paused())() && !online();
        },
        get children() {
          var _el$8 = _tmpl$4();
          web.insert(_el$8, web.createComponent(solidJs.Show, {
            get when() {
              return ctrl()?.source === "linux-js";
            },
            get fallback() {
              return ["Controller not detected · connect it and ", _tmpl$20()];
            },
            get children() {
              return ["Controller not detected · ", (() => {
                var _el$9 = _tmpl$3();
                web.insert(_el$9, () => ctrl()?.device);
                return _el$9;
              })()];
            }
          }));
          return _el$8;
        }
      }), null);
      web.insert(_el$3, web.createComponent(solidJs.Show, {
        get when() {
          return web.memo(() => !!!paused())() && online();
        },
        get children() {
          return [web.createComponent(solidJs.Show, {
            get when() {
              return props.mode() === "normal";
            },
            get children() {
              return [web.createComponent(solidJs.Show, {
                get when() {
                  return props.pending() > 0;
                },
                get children() {
                  return [(() => {
                    var _el$0 = _tmpl$5(), _el$1 = _el$0.firstChild;
                    web.insert(_el$0, () => props.pending(), _el$1);
                    return _el$0;
                  })(), _tmpl$6()];
                }
              }), web.createComponent(solidJs.Show, {
                get when() {
                  return props.pending() === 0;
                },
                get children() {
                  return _tmpl$7();
                }
              }), _tmpl$8(), _tmpl$9(), _tmpl$0(), _tmpl$1()];
            }
          }), web.createComponent(solidJs.Show, {
            get when() {
              return props.mode() === "answer";
            },
            get children() {
              return [_tmpl$10(), _tmpl$11(), _tmpl$12(), _tmpl$13(), _tmpl$14()];
            }
          }), web.createComponent(solidJs.Show, {
            get when() {
              return props.mode() === "switcher";
            },
            get children() {
              return [_tmpl$15(), _tmpl$16(), _tmpl$17()];
            }
          }), web.createComponent(solidJs.Show, {
            get when() {
              return props.mode() === "dictating";
            },
            get children() {
              return web.createComponent(solidJs.Show, {
                get when() {
                  return props.phase() === "finishing";
                },
                get fallback() {
                  return _tmpl$21();
                },
                get children() {
                  return _tmpl$18();
                }
              });
            }
          })];
        }
      }), null);
      web.effect((_p$) => {
        var _v$ = "xb-hud" + (paused() ? " xb-paused" : "") + (!online() && !paused() ? " xb-offline" : ""), _v$2 = dotClass(), _v$3 = "xb-mode xb-mode-" + badge().toLowerCase();
        _v$ !== _p$.e && web.className(_el$3, _p$.e = _v$);
        _v$2 !== _p$.t && web.className(_el$4, _p$.t = _v$2);
        _v$3 !== _p$.a && web.className(_el$6, _p$.a = _v$3);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0
      });
      return _el$2;
    }
  })];
}
function AnswerOverlay(props) {
  const ui = props.ui;
  solidJs.onCleanup(() => props.onDispose());
  return web.createComponent(solidJs.Show, {
    get when() {
      return props.state();
    },
    children: (current) => {
      const st = current;
      const field = () => st().fields[st().fieldIndex];
      const rows = () => rowsFor(field(), st());
      const description = () => {
        const s = st();
        const progress = s.fields.length > 1 ? `Question ${s.fieldIndex + 1} of ${s.fields.length}` : "Question";
        return `${progress} · A select · Y submit · B back`;
      };
      const typeHint = () => {
        const f = field();
        if (!f) return "";
        const base = f.type === "multiselect" ? "Pick any" : (f.options?.length ?? 0) > 0 ? f.custom ? "Pick one or type your own" : "Pick one" : "Type your answer";
        return f.required ? `${base} · Required` : base;
      };
      return web.createComponent(ui.Dialog, {
        get title() {
          return st().form.title || "Questions";
        },
        get description() {
          return description();
        },
        size: "large",
        get footer() {
          return (() => {
            var _el$33 = _tmpl$24(), _el$34 = _el$33.firstChild, _el$35 = _el$34.nextSibling, _el$36 = _el$35.firstChild, _el$37 = _el$36.nextSibling;
            web.addEventListener(_el$36, "click", props.onBack, true);
            web.addEventListener(_el$37, "click", props.onSubmit, true);
            web.insert(_el$37, () => st().busy ? "Submitting…" : "Submit");
            web.effect(() => _el$37.disabled = st().busy);
            return _el$33;
          })();
        },
        get children() {
          var _el$27 = _tmpl$23(), _el$28 = _el$27.firstChild, _el$29 = _el$28.firstChild, _el$30 = _el$29.nextSibling, _el$31 = _el$28.nextSibling;
          web.insert(_el$29, (() => {
            var _c$ = web.memo(() => st().fields.length > 1);
            return () => _c$() ? `${st().fieldIndex + 1} / ${st().fields.length}` : "Question";
          })());
          web.insert(_el$30, typeHint);
          web.insert(_el$27, web.createComponent(solidJs.Show, {
            get when() {
              return field();
            },
            children: (f) => [(() => {
              var _el$38 = _tmpl$25();
              web.insert(_el$38, () => f().title || f().key);
              return _el$38;
            })(), web.createComponent(solidJs.Show, {
              get when() {
                return f().description;
              },
              get children() {
                var _el$39 = _tmpl$26();
                web.insert(_el$39, () => f().description);
                return _el$39;
              }
            })]
          }), _el$31);
          web.insert(_el$31, web.createComponent(solidJs.Index, {
            get each() {
              return rows();
            },
            children: (row, index) => {
              const active = () => st().rowIndex === index;
              const checked = () => isRowChecked(row(), field(), st());
              const isCustom = () => row().kind === "custom";
              return (() => {
                var _el$40 = _tmpl$29(), _el$41 = _el$40.firstChild, _el$42 = _el$41.nextSibling;
                _el$40.$$click = () => props.onSelectRow(index);
                web.insert(_el$41, () => checked() ? "✓" : "");
                web.insert(_el$42, web.createComponent(solidJs.Show, {
                  get when() {
                    return isCustom();
                  },
                  get fallback() {
                    return [(() => {
                      var _el$45 = _tmpl$27();
                      web.insert(_el$45, () => row().label);
                      return _el$45;
                    })(), web.createComponent(solidJs.Show, {
                      get when() {
                        return row().description;
                      },
                      get children() {
                        var _el$46 = _tmpl$30();
                        web.insert(_el$46, () => row().description);
                        return _el$46;
                      }
                    })];
                  },
                  get children() {
                    return [(() => {
                      var _el$43 = _tmpl$27();
                      web.insert(_el$43, () => row().label);
                      return _el$43;
                    })(), (() => {
                      var _el$44 = _tmpl$28();
                      _el$44.$$click = (event) => event.stopPropagation();
                      _el$44.$$input = (event) => props.onInput(event.currentTarget.value);
                      _el$44.addEventListener("focus", () => props.onInputFocus());
                      web.use((el) => props.registerInput(el), _el$44);
                      web.effect(() => web.setAttribute(_el$44, "placeholder", row().label));
                      web.effect(() => _el$44.value = st().customText[field()?.key ?? ""] ?? "");
                      return _el$44;
                    })()];
                  }
                }));
                web.effect((_p$) => {
                  var _v$4 = "xb-option" + (active() ? " xb-active" : "") + (checked() ? " xb-checked" : ""), _v$5 = "xb-mark" + (field()?.type === "multiselect" ? " xb-square" : "") + (checked() ? " xb-on" : "");
                  _v$4 !== _p$.e && web.className(_el$40, _p$.e = _v$4);
                  _v$5 !== _p$.t && web.className(_el$41, _p$.t = _v$5);
                  return _p$;
                }, {
                  e: void 0,
                  t: void 0
                });
                return _el$40;
              })();
            }
          }));
          web.insert(_el$27, web.createComponent(solidJs.Show, {
            get when() {
              return st().error;
            },
            get children() {
              var _el$32 = _tmpl$22();
              web.insert(_el$32, () => st().error);
              return _el$32;
            }
          }), null);
          return _el$27;
        }
      });
    }
  });
}
function SwitcherOverlay(props) {
  const ui = props.ui;
  solidJs.onCleanup(() => props.onDispose());
  return web.createComponent(solidJs.Show, {
    get when() {
      return props.state();
    },
    children: (current) => {
      const st = current;
      return web.createComponent(ui.Dialog, {
        title: "Switch session tab",
        description: "D-pad ↑↓ choose · A switch · B close",
        size: "normal",
        get footer() {
          return (() => {
            var _el$48 = _tmpl$32(), _el$49 = _el$48.firstChild, _el$50 = _el$49.nextSibling, _el$51 = _el$50.firstChild;
            web.addEventListener(_el$51, "click", props.onClose, true);
            return _el$48;
          })();
        },
        get children() {
          var _el$47 = _tmpl$31();
          web.insert(_el$47, web.createComponent(solidJs.Index, {
            get each() {
              return st().tabs;
            },
            children: (tab, index) => (() => {
              var _el$52 = _tmpl$34(), _el$53 = _el$52.firstChild, _el$54 = _el$53.nextSibling;
              _el$52.$$click = () => props.onPick(index);
              web.insert(_el$53, () => String(index + 1).padStart(2, "0"));
              web.insert(_el$54, () => tab().title);
              web.insert(_el$52, web.createComponent(solidJs.Show, {
                get when() {
                  return tab().active;
                },
                get children() {
                  return _tmpl$33();
                }
              }), null);
              web.effect(() => web.className(_el$52, "xb-switch-row" + (st().index === index ? " xb-active" : "")));
              return _el$52;
            })()
          }));
          return _el$47;
        }
      });
    }
  });
}
web.delegateEvents(["click", "input"]);
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
const setupWindow = (ctx) => {
  const bus = ctx.main(ControllerBus);
  const [mode, setModeSignal] = solidJs.createSignal("normal");
  const [answer, setAnswer] = solidJs.createSignal(null);
  const [switcher, setSwitcher] = solidJs.createSignal(null);
  const [dictationPhase, setDictationPhase] = solidJs.createSignal("idle");
  let dictationReturnMode = "normal";
  let customInputEl = null;
  let currentDialog = null;
  let dialogSeq = 0;
  let lastScrollErrorToast = 0;
  let disposed = false;
  const log = (level, message, data2) => {
    try {
      const detail = data2 === void 0 ? "" : typeof data2 === "string" ? data2 : JSON.stringify(data2);
      void bus.log({
        level,
        message,
        data: detail
      }).catch(() => {
      });
    } catch {
    }
  };
  const toast = (title, description, variant = "default", duration = 3500) => {
    ctx.toast.show({
      title,
      description,
      variant,
      duration
    });
  };
  const server = () => {
    const direct = ctx.servers.get("sidecar");
    if (direct) return direct;
    for (const id of ctx.servers.list()) {
      const candidate = ctx.servers.get(id);
      if (candidate?.builtin) return candidate;
    }
    return void 0;
  };
  const data = () => server()?.data;
  const pendingForms = () => {
    const session = ctx.sessions.current();
    const d = data();
    if (!session || !d) return [];
    try {
      const list = d.session.form.list(session.id, session.location) ?? [];
      return list.filter((form) => form && form.sessionID === session.id);
    } catch {
      return [];
    }
  };
  const questionForms = () => {
    const all = pendingForms();
    const questions = all.filter((form) => {
      const kind = form.metadata && form.metadata.kind;
      return kind === "question";
    });
    return questions.length > 0 ? questions : all;
  };
  const sessionHasPending = (sessionID) => {
    const d = data();
    if (!d) return false;
    try {
      const forms = d.session.form.list(sessionID) ?? [];
      if (forms.some((form) => form && form.sessionID === sessionID)) return true;
      const permissions = d.session.permission.list(sessionID) ?? [];
      return permissions.length > 0;
    } catch {
      return false;
    }
  };
  const reportState = async () => {
    try {
      await bus.reportState({
        mode: mode(),
        pendingQuestions: pendingForms().length,
        tabs: ctx.tabs.list().length
      });
    } catch {
    }
  };
  const setMode = (next) => {
    if (mode() !== next) {
      setModeSignal(next);
      log("info", "mode changed", {
        mode: next
      });
    }
    void reportState();
  };
  function disposeDialog(token) {
    const current = currentDialog;
    if (!current || current.token !== token) return;
    currentDialog = null;
    if (current.kind === "answer") {
      setAnswer(null);
      customInputEl = null;
      if (mode() === "dictating" && dictationReturnMode === "answer") {
        void bus.hex({
          action: "cancel"
        }).catch(() => {
        });
        setDictationPhase("idle");
        setMode("normal");
        return;
      }
      if (mode() === "answer") setMode("normal");
    } else {
      setSwitcher(null);
      if (mode() === "switcher") setMode("normal");
    }
  }
  function closeAnswerOverlay() {
    const current = currentDialog;
    currentDialog = null;
    if (current?.kind === "answer") current.handle.close();
    setAnswer(null);
    customInputEl = null;
    if (mode() === "answer") setMode("normal");
  }
  function closeSwitcherOverlay() {
    const current = currentDialog;
    currentDialog = null;
    if (current?.kind === "switcher") current.handle.close();
    setSwitcher(null);
    if (mode() === "switcher") setMode("normal");
  }
  function focusCustomInput() {
    setTimeout(() => {
      if (!customInputEl || !customInputEl.isConnected) return;
      customInputEl.focus();
      const length = customInputEl.value.length;
      try {
        customInputEl.setSelectionRange(length, length);
      } catch {
      }
    }, 30);
  }
  function cycleTab(direction) {
    const tabs = ctx.tabs.list();
    if (tabs.length < 2) return;
    const activeIndex = tabs.findIndex((tab) => tab.active);
    const base = activeIndex < 0 ? 0 : activeIndex;
    const next = tabs[(base + direction + tabs.length) % tabs.length];
    if (!next) return;
    ctx.tabs.focus(next.key);
    log("debug", "tab focus", {
      direction,
      key: next.key,
      total: tabs.length
    });
  }
  function jumpAttention(direction) {
    const tabs = ctx.tabs.list();
    if (tabs.length < 2) {
      toast("Xbox controller", "Only one tab is open", "default", 2e3);
      return;
    }
    const activeIndex = tabs.findIndex((tab) => tab.active);
    const base = activeIndex < 0 ? 0 : activeIndex;
    for (let step = 1; step < tabs.length; step++) {
      const candidate = tabs[(base + direction * step + tabs.length * 2) % tabs.length];
      if (!candidate || candidate.key === tabs[base]?.key) continue;
      const sessionID = candidate.session?.id;
      if (!sessionID) continue;
      if (sessionHasPending(sessionID)) {
        ctx.tabs.focus(candidate.key);
        log("info", "attention jump", {
          direction,
          key: candidate.key,
          sessionID
        });
        toast("Tab needs attention", candidateTitle(candidate), "default", 2200);
        return;
      }
    }
    toast("No other tab needs attention", "Pending forms or permissions appear here", "default", 2400);
  }
  function candidateTitle(tab) {
    const sessionID = tab.session?.id;
    if (!sessionID) return "New session draft";
    try {
      return data()?.session.get(sessionID)?.title?.trim() || `Session ${sessionID.slice(-6)}`;
    } catch {
      return `Session ${sessionID.slice(-6)}`;
    }
  }
  function handleScroll(kind) {
    const result = scrollTimeline(kind);
    if (!result.ok) {
      log("warn", "scroll failed", {
        kind,
        error: result.error,
        candidates: result.candidates.slice(0, 6)
      });
      if (Date.now() - lastScrollErrorToast > 6e3) {
        lastScrollErrorToast = Date.now();
        toast("Could not scroll the timeline", "Run “Xbox controller: Log debug context” and check the log", "error", 4500);
      }
      return;
    }
    log("debug", "scroll", {
      kind,
      ...result
    });
  }
  async function openAnswer() {
    if (mode() !== "normal" || currentDialog) return;
    const session = ctx.sessions.current();
    const d = data();
    if (!session || !d) {
      toast("Xbox controller", "Open a session first", "default", 2200);
      return;
    }
    try {
      await d.session.form.sync(session.id, session.location);
    } catch {
    }
    if (mode() !== "normal" || currentDialog) return;
    const forms = questionForms();
    if (forms.length === 0) {
      ctx.screen.current()?.composer.focus();
      toast("No pending question", "Prompt focused — press X to dictate", "default", 2400);
      return;
    }
    const first = forms[0];
    const state = initAnswerState(first);
    if (state.fields.length === 0) {
      toast("Unsupported question", "This form has no answerable fields", "error", 3200);
      return;
    }
    setAnswer(state);
    setMode("answer");
    const token = ++dialogSeq;
    const handle = ctx.dialogs.open(() => web.createComponent(AnswerOverlay, {
      get ui() {
        return ctx.ui;
      },
      state: answer,
      onSubmit: () => void answerSubmit(),
      onBack: () => {
        closeAnswerOverlay();
        toast("Question left pending", "Press A to reopen it", "default", 2200);
      },
      onSelectRow: (index) => answerSelectRow(index),
      onInputFocus: () => answerInputFocus(),
      onInput: (text) => answerInput(text),
      registerInput: (el) => {
        customInputEl = el;
      },
      onDispose: () => disposeDialog(token)
    }));
    currentDialog = {
      kind: "answer",
      token,
      handle
    };
    log("info", "answer overlay opened", {
      formID: state.form.id,
      title: state.form.title,
      fields: state.fields.map((field) => ({
        key: field.key,
        type: field.type,
        options: field.options?.length ?? 0,
        custom: !!field.custom,
        required: !!field.required
      }))
    });
  }
  function answerMoveRow(delta) {
    const s = answer();
    if (!s || s.busy) return;
    setAnswer(moveRow(s, delta));
  }
  function answerMoveField(delta) {
    const s = answer();
    if (!s || s.busy) return;
    setAnswer(moveField(s, delta));
  }
  function answerSelectCurrent() {
    const s = answer();
    if (!s || s.busy) return;
    const field = s.fields[s.fieldIndex];
    if (!field) return;
    const row = rowsFor(field)[s.rowIndex];
    const next = applySelect(s);
    setAnswer(next);
    if (row?.kind === "custom") focusCustomInput();
  }
  function answerSelectRow(index) {
    const s = answer();
    if (!s || s.busy) return;
    const field = s.fields[s.fieldIndex];
    if (!field) return;
    const row = rowsFor(field)[index];
    const next = selectRow(s, index);
    setAnswer(next);
    if (row?.kind === "custom") focusCustomInput();
  }
  function answerInputFocus() {
    const s = answer();
    if (!s) return;
    const field = s.fields[s.fieldIndex];
    if (!field) return;
    const rows = rowsFor(field);
    const customIndex = rows.findIndex((row) => row.kind === "custom");
    const withRow = customIndex >= 0 ? {
      ...s,
      rowIndex: customIndex
    } : s;
    setAnswer(setCustomEditing(withRow));
  }
  function answerInput(text) {
    const s = answer();
    if (!s) return;
    setAnswer(setCustomText(s, text));
  }
  async function answerSubmit() {
    const s = answer();
    if (!s || s.busy) return;
    const result = buildAnswer(s);
    if (!result.answer) {
      setAnswer({
        ...s,
        error: result.error ?? "Invalid answer"
      });
      return;
    }
    const d = data();
    if (!d) {
      setAnswer({
        ...s,
        error: "OpenCode server is not ready"
      });
      return;
    }
    setAnswer({
      ...s,
      busy: true,
      error: ""
    });
    try {
      await d.session.form.reply({
        sessionID: s.form.sessionID,
        formID: s.form.id,
        answer: result.answer
      });
      log("info", "form replied", {
        formID: s.form.id,
        answer: result.answer
      });
      closeAnswerOverlay();
      toast("Answer submitted", s.form.title || "Question resolved", "success", 2500);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log("error", "form.reply failed", {
        formID: s.form.id,
        message
      });
      setAnswer({
        ...s,
        busy: false,
        error: `Could not submit: ${message}`
      });
    }
  }
  function openSwitcher() {
    if (mode() !== "normal" || currentDialog) return;
    const tabs = ctx.tabs.list();
    if (tabs.length < 2) {
      toast("Xbox controller", "Only one tab is open", "default", 2e3);
      return;
    }
    const index = Math.max(0, tabs.findIndex((tab) => tab.active));
    setSwitcher({
      tabs: tabs.map((tab) => ({
        key: tab.key,
        title: candidateTitle(tab),
        active: !!tab.active
      })),
      index
    });
    setMode("switcher");
    const token = ++dialogSeq;
    const handle = ctx.dialogs.open(() => web.createComponent(SwitcherOverlay, {
      get ui() {
        return ctx.ui;
      },
      state: switcher,
      onPick: (picked) => selectSwitcher(picked),
      onClose: () => closeSwitcherOverlay(),
      onDispose: () => disposeDialog(token)
    }));
    currentDialog = {
      kind: "switcher",
      token,
      handle
    };
    log("info", "switcher opened", {
      tabs: tabs.length,
      index
    });
  }
  function moveSwitcher(delta) {
    const s = switcher();
    if (!s || s.tabs.length === 0) return;
    const index = (s.index + delta + s.tabs.length) % s.tabs.length;
    setSwitcher({
      ...s,
      index
    });
  }
  function selectSwitcher(index) {
    const s = switcher();
    if (!s) return;
    const targetIndex = index ?? s.index;
    const tab = s.tabs[targetIndex];
    if (tab) {
      ctx.tabs.focus(tab.key);
      log("info", "switcher focus", {
        key: tab.key,
        title: tab.title
      });
    }
    closeSwitcherOverlay();
  }
  function endDictation() {
    setDictationPhase("idle");
    const back = dictationReturnMode;
    if (mode() === "dictating") setMode(back);
    if (back === "answer" && answer()) focusCustomInput();
  }
  function finishDictation(pasted) {
    endDictation();
    if (pasted) toast("Dictation finished", "Transcript pasted at the cursor", "success", 2e3);
    else toast("Hex is still transcribing", "Wait a moment before changing tabs", "default", 3500);
  }
  async function startDictation(returnMode, focusTarget) {
    if (disposed) return;
    dictationReturnMode = returnMode;
    setDictationPhase("recording");
    setMode("dictating");
    focusTarget();
    await sleep(45);
    try {
      await bus.focusSelf();
    } catch {
    }
    await sleep(25);
    const res = await bus.hex({
      action: "toggle"
    });
    log(res.ok ? "info" : "error", "hex dictation start", {
      ok: res.ok,
      state: res.state,
      message: res.message,
      raw: res.raw.slice(0, 240)
    });
    if (!res.ok) {
      endDictation();
      toast("Hex dictation failed", res.message || "Is Hex running?", "error", 5e3);
    }
  }
  async function stopDictation() {
    if (dictationPhase() !== "recording") return;
    setDictationPhase("finishing");
    const res = await bus.hex({
      action: "toggle"
    });
    log(res.ok ? "info" : "error", "hex dictation stop", {
      ok: res.ok,
      state: res.state,
      message: res.message,
      raw: res.raw.slice(0, 240)
    });
    if (!res.ok) {
      endDictation();
      toast("Hex dictation failed", res.message || "Could not stop dictation", "error", 5e3);
      return;
    }
    const started = Date.now();
    await sleep(750);
    while (Date.now() - started < 25e3 && !disposed) {
      const status = await bus.hex({
        action: "status"
      });
      log("debug", "hex status poll", {
        ok: status.ok,
        state: status.state,
        message: status.message
      });
      if (status.ok && status.state === "idle") {
        finishDictation(true);
        return;
      }
      await sleep(320);
    }
    if (!disposed) finishDictation(false);
  }
  async function cancelDictation() {
    if (mode() !== "dictating" || dictationPhase() !== "recording") return;
    const res = await bus.hex({
      action: "cancel"
    });
    log(res.ok ? "info" : "warn", "hex dictation cancel", {
      ok: res.ok,
      state: res.state,
      message: res.message
    });
    endDictation();
    toast("Dictation cancelled", "Nothing was pasted", "default", 2e3);
  }
  function toggleDictate() {
    if (mode() === "dictating") {
      void stopDictation();
      return;
    }
    if (mode() === "normal") {
      void startDictation("normal", () => ctx.screen.current()?.composer.focus());
      return;
    }
    if (mode() === "answer") {
      const s = answer();
      if (!s || s.busy) return;
      const field = s.fields[s.fieldIndex];
      if (!field) return;
      const rows = rowsFor(field);
      const row = rows[s.rowIndex];
      if (!row || row.kind !== "custom") {
        toast("Dictate a custom answer", "Move to “Type your own answer…” first", "default", 2800);
        return;
      }
      setAnswer(setCustomEditing(s));
      focusCustomInput();
      void startDictation("answer", focusCustomInput);
    }
  }
  async function interruptSession() {
    const session = ctx.sessions.current();
    const srv = server();
    if (!session || !srv) return;
    try {
      const result = await srv.client.session.interrupt({
        sessionID: session.id,
        resume: false
      });
      log("info", "session interrupt", {
        sessionID: session.id,
        interrupted: result.interrupted
      });
      toast(result.interrupted ? "Run interrupted" : "Nothing to interrupt", result.interrupted ? void 0 : "The current session is not running", "default", 2e3);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log("error", "session interrupt failed", {
        sessionID: session.id,
        message
      });
      toast("Could not interrupt the run", message, "error", 4e3);
    }
  }
  function showHelp() {
    toast("Xbox controller map", "Normal: D-pad ←→ tabs · ↑↓ scroll · LT/RT page · A answer/prompt · X dictate · Y switcher · LB/RB attention · View next window · L3/R3 top/latest · hold B stop · hold Menu pause.  Answer: D-pad move/change question · A select · X dictate custom · Y submit · B back.", "default", 8e3);
  }
  async function handleAction(event) {
    const name = event.name;
    const before = mode();
    log("debug", "action", {
      name,
      mode: before
    });
    try {
      switch (name) {
        case "tab.prev":
          cycleTab(-1);
          break;
        case "tab.next":
          cycleTab(1);
          break;
        case "scroll.line.up":
          handleScroll("line.up");
          break;
        case "scroll.line.down":
          handleScroll("line.down");
          break;
        case "scroll.page.up":
          handleScroll("page.up");
          break;
        case "scroll.page.down":
          handleScroll("page.down");
          break;
        case "scroll.top":
          handleScroll("top");
          break;
        case "scroll.bottom":
          handleScroll("bottom");
          break;
        case "attention.prev":
          jumpAttention(-1);
          break;
        case "attention.next":
          jumpAttention(1);
          break;
        case "answer.open":
          await openAnswer();
          break;
        case "answer.prev":
          answerMoveRow(-1);
          break;
        case "answer.next":
          answerMoveRow(1);
          break;
        case "answer.prevField":
          answerMoveField(-1);
          break;
        case "answer.nextField":
          answerMoveField(1);
          break;
        case "answer.select":
          answerSelectCurrent();
          break;
        case "answer.submit":
          await answerSubmit();
          break;
        case "answer.back":
          closeAnswerOverlay();
          toast("Question left pending", "Press A to reopen it", "default", 2200);
          break;
        case "dictate.toggle":
          toggleDictate();
          break;
        case "dictate.cancel":
          await cancelDictation();
          break;
        case "session.interrupt":
          await interruptSession();
          break;
        case "switcher.open":
          openSwitcher();
          break;
        case "switcher.prev":
          moveSwitcher(-1);
          break;
        case "switcher.next":
          moveSwitcher(1);
          break;
        case "switcher.select":
          selectSwitcher();
          break;
        case "switcher.close":
          closeSwitcherOverlay();
          break;
        case "help.toggle":
          showHelp();
          break;
        case "notice.onlyWindow":
          toast("Xbox controller", "Only one OpenCode window is open", "default", 2200);
          break;
        default:
          log("warn", "unknown action", {
            name,
            mode: before
          });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log("error", "action failed", {
        name,
        message
      });
      toast("Xbox controller error", `${name}: ${message}`, "error", 5e3);
    }
  }
  solidJs.createEffect(() => {
    const session = ctx.sessions.current();
    const d = data();
    if (!session || !d) return;
    void d.session.form.sync(session.id, session.location).catch(() => {
    });
    void d.session.permission.sync(session.id).catch(() => {
    });
  });
  solidJs.createEffect(() => {
    const d = data();
    const tabs = ctx.tabs.list();
    if (!d) return;
    for (const tab of tabs) {
      const sessionID = tab.session?.id;
      if (!sessionID) continue;
      void d.session.form.sync(sessionID).catch(() => {
      });
      void d.session.permission.sync(sessionID).catch(() => {
      });
    }
  });
  gui$1.createKeyed(() => data(), (d) => {
    const offs = [d.on("form.created", (event) => {
      const form = event?.data?.form;
      if (!form) return;
      const session = ctx.sessions.current();
      if (!session || form.sessionID !== session.id) return;
      log("info", "event form.created", {
        formID: form.id,
        kind: form.metadata && form.metadata.kind,
        title: form.title
      });
      toast("Question ready", "Press A on the controller to answer", "default", 4200);
    }), d.on("form.replied", (event) => {
      const id = event?.data?.id;
      const current = answer();
      if (!id || !current || current.form.id !== id || current.busy) return;
      if (currentDialog?.kind === "answer") {
        closeAnswerOverlay();
        toast("Question resolved", void 0, "default", 2200);
      }
    }), d.on("form.cancelled", (event) => {
      const id = event?.data?.id;
      const current = answer();
      if (!id || !current || current.form.id !== id) return;
      if (currentDialog?.kind === "answer") {
        closeAnswerOverlay();
        toast("Question dismissed", void 0, "default", 2200);
      }
    })];
    solidJs.onCleanup(() => {
      for (const off of offs) {
        try {
          off();
        } catch {
        }
      }
    });
  });
  const offAction = bus.on("action", (event) => {
    void handleAction(event);
  });
  const stopPad = startPadPoller({
    active: () => {
      const state = bus.state();
      return state?.source === "gamepad" && state.enabled;
    },
    onEdge: (edge) => {
      void bus.input(edge).catch(() => {
      });
    },
    onStatus: (connected, name) => {
      void bus.padStatus({
        connected,
        name
      }).catch(() => {
      });
    }
  });
  ctx.add(gui$1.Slot, {
    at: "window.bottom",
    render: () => web.createComponent(Hud, {
      state: () => bus.state(),
      mode,
      pending: () => pendingForms().length,
      phase: dictationPhase
    })
  });
  ctx.add(gui$1.Command, () => ({
    id: "toggle",
    title: "Xbox controller: Enable / pause controller",
    keywords: "xbox gamepad controller pause resume",
    run: async () => {
      try {
        const current = bus.state();
        const next = !(current?.enabled ?? true);
        await bus.setEnabled({
          enabled: next
        });
        toast(next ? "Xbox controller enabled" : "Xbox controller paused", next ? "Controller input is live in the focused window" : "Run this command again to resume", "default", 2200);
      } catch (error) {
        toast("Xbox controller", String(error), "error", 4e3);
      }
    }
  }));
  ctx.add(gui$1.Command, () => ({
    id: "answer",
    title: "Xbox controller: Answer pending question",
    keywords: "xbox gamepad question form answer overlay",
    run: () => {
      void openAnswer();
    }
  }));
  ctx.add(gui$1.Command, () => ({
    id: "debug",
    title: "Xbox controller: Log debug context",
    keywords: "xbox gamepad debug scroll dom candidates",
    run: () => {
      const session = ctx.sessions.current();
      log("info", "debug context", {
        mode: mode(),
        sessionID: session?.id,
        tabs: ctx.tabs.list().length,
        pendingForms: pendingForms().map((form) => ({
          id: form.id,
          title: form.title,
          kind: form.metadata && form.metadata.kind,
          fields: form.fields?.length ?? 0
        })),
        fieldsAnswerable: answer()?.fields.length,
        activeElement: document.activeElement?.tagName,
        scrollCandidates: scrollCandidates()
      });
      toast("Debug context logged", "See xbox-controller.log in the OS temp folder (or OPENCODE_XBOX_LOG)", "default", 2400);
    }
  }));
  const probeTimer = setTimeout(() => {
    log("info", "initial scroll probe", {
      candidates: scrollCandidates(),
      url: location.pathname,
      tabs: ctx.tabs.list().map((tab) => ({
        key: tab.key,
        active: !!tab.active,
        sessionID: tab.session?.id,
        title: candidateTitle(tab)
      })),
      hud: !!document.querySelector(".xb-hud"),
      state: bus.state(),
      activeElement: document.activeElement?.tagName
    });
  }, 3200);
  solidJs.onCleanup(() => {
    disposed = true;
    clearTimeout(probeTimer);
    offAction();
    stopPad();
    if (mode() === "dictating") {
      void bus.hex({
        action: "cancel"
      }).catch(() => {
      });
    }
    const current = currentDialog;
    currentDialog = null;
    current?.handle.close();
  });
};
const gui = gui$1.Plugin.define({
  i18n: {
    en: {
      title: "Xbox controller"
    }
  },
  setup: setupWindow,
  main
});
exports.default = gui;
