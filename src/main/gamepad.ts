import { createReadStream, existsSync, readFileSync, type ReadStream } from "node:fs"
import { basename } from "node:path"

export type Control =
  | "a"
  | "b"
  | "x"
  | "y"
  | "lb"
  | "rb"
  | "view"
  | "menu"
  | "l3"
  | "r3"
  | "lt"
  | "rt"
  | "dpad-up"
  | "dpad-down"
  | "dpad-left"
  | "dpad-right"

export type InputEvent = { control: Control; pressed: boolean }

const BUTTONS: Record<number, Control> = {
  0: "a",
  1: "b",
  2: "x",
  3: "y",
  4: "lb",
  5: "rb",
  6: "view",
  7: "menu",
  9: "l3",
  10: "r3",
}

const HAT = 16384
const TRIGGER_DOWN = 0.5
const TRIGGER_UP = 0.3

/**
 * Reads Linux joystick API events from /dev/input/jsN.
 * Each record is 8 bytes: u32 time, i16 value, u8 type (1 button / 2 axis), u8 number.
 */
export class LinuxJoystick {
  private stream: ReadStream | undefined
  private buffer: Buffer = Buffer.alloc(0)
  private retry: NodeJS.Timeout | undefined
  private disposed = false

  private buttons = new Map<number, boolean>()
  private hatX: Control | undefined
  private hatY: Control | undefined
  private triggers: Record<"lt" | "rt", boolean> = { lt: false, rt: false }
  private warnedAxes = new Set<number>()

  constructor(
    private readonly path: string,
    private readonly onEvent: (event: InputEvent) => void,
    private readonly onStatus: (connected: boolean, name: string, detail: string) => void,
    private readonly onUnknownAxis?: (axis: number, value: number) => void,
  ) {}

  start() {
    this.open()
  }

  dispose() {
    this.disposed = true
    if (this.retry) clearTimeout(this.retry)
    this.retry = undefined
    const stream = this.stream
    this.stream = undefined
    stream?.destroy()
  }

  private deviceName() {
    try {
      const id = basename(this.path)
      return readFileSync(`/sys/class/input/${id}/device/name`, "utf8").trim() || id
    } catch {
      return this.path
    }
  }

  private open() {
    if (this.disposed) return
    this.buffer = Buffer.alloc(0)
    if (!existsSync(this.path)) {
      this.onStatus(false, this.deviceName(), "not present")
      this.scheduleRetry()
      return
    }

    let stream: ReadStream
    try {
      stream = createReadStream(this.path, { highWaterMark: 64 })
    } catch (error) {
      this.onStatus(false, this.deviceName(), String(error))
      this.scheduleRetry()
      return
    }
    this.stream = stream

    const down = (detail: string) => {
      if (this.stream !== stream) return
      this.stream = undefined
      stream.destroy()
      this.resetState()
      this.onStatus(false, this.deviceName(), detail)
      this.scheduleRetry()
    }

    stream.on("open", () => {
      if (this.disposed) {
        stream.destroy()
        return
      }
      this.resetState()
      this.onStatus(true, this.deviceName(), "connected")
    })
    stream.on("data", (chunk: Buffer | string) => {
      if (this.disposed || this.stream !== stream) return
      this.onData(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    stream.on("error", (error) => down(String(error)))
    stream.on("close", () => {
      if (!this.disposed) down("closed")
    })
    stream.on("end", () => {
      if (!this.disposed) down("ended")
    })
  }

  private scheduleRetry() {
    if (this.disposed || this.retry) return
    this.retry = setTimeout(() => {
      this.retry = undefined
      this.open()
    }, 2000)
  }

  private resetState() {
    this.buttons.clear()
    this.hatX = undefined
    this.hatY = undefined
    this.triggers = { lt: false, rt: false }
  }

  private onData(chunk: Buffer) {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    let offset = 0
    while (this.buffer.length - offset >= 8) {
      const type = this.buffer[offset + 6]
      const number = this.buffer[offset + 7]
      const value = this.buffer.readInt16LE(offset + 4)
      offset += 8
      // 0x80 marks an initial state dump when the device is opened; not a user action.
      if (type & 0x80) continue
      if (type === 1) this.onButton(number, value)
      else if (type === 2) this.onAxis(number, value)
    }
    this.buffer = offset === 0 ? this.buffer : this.buffer.subarray(offset)
  }

  private emit(control: Control, pressed: boolean) {
    this.onEvent({ control, pressed })
  }

  private onButton(number: number, value: number) {
    const control = BUTTONS[number]
    if (!control) return
    const pressed = value === 1
    if ((this.buttons.get(number) ?? false) === pressed) return
    this.buttons.set(number, pressed)
    this.emit(control, pressed)
  }

  private onAxis(number: number, value: number) {
    switch (number) {
      case 2:
      case 5: {
        const control = number === 2 ? "lt" : "rt"
        const normalized = (value + 32768) / 65535
        const was = this.triggers[control]
        const next = was ? normalized > TRIGGER_UP : normalized >= TRIGGER_DOWN
        if (next !== was) {
          this.triggers[control] = next
          this.emit(control, next)
        }
        return
      }
      case 6: {
        const next = value < -HAT ? "dpad-left" : value > HAT ? "dpad-right" : undefined
        if (next === this.hatX) return
        if (this.hatX) this.emit(this.hatX, false)
        this.hatX = next
        if (next) this.emit(next, true)
        return
      }
      case 7: {
        const next = value < -HAT ? "dpad-up" : value > HAT ? "dpad-down" : undefined
        if (next === this.hatY) return
        if (this.hatY) this.emit(this.hatY, false)
        this.hatY = next
        if (next) this.emit(next, true)
        return
      }
      default: {
        // Left/right sticks are intentionally unused in P0. Log each unknown axis once.
        if (!this.warnedAxes.has(number)) {
          this.warnedAxes.add(number)
          this.onUnknownAxis?.(number, value)
        }
      }
    }
  }
}
