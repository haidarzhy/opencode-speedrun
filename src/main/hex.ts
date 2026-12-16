import { execFile } from "node:child_process"
import type { HexAction } from "../contract"

export type { HexAction }

export interface HexResult {
  ok: boolean
  state: string
  message: string
  raw: string
}

function argsFor(action: HexAction) {
  if (action === "status") return ["status", "--json"]
  return ["dictation", action, "--json"]
}

function parse(raw: string, action: HexAction): { state: string; message: string } {
  let json: any
  try {
    json = JSON.parse(raw)
  } catch {
    return { state: "unknown", message: raw.trim().slice(0, 300) }
  }

  if (action === "status") {
    const capture = json?.capture
    const captureState = String(capture?.state ?? "unknown")
    const pending = Number(capture?.pending_jobs ?? 0)
    const state = captureState === "recording" ? "recording" : pending > 0 ? "transcribing" : captureState
    return { state, message: `capture=${captureState} pending=${pending}` }
  }

  const message = String(json?.message ?? json?.status ?? "")
  const lowered = message.toLowerCase()
  const state = lowered.includes("start")
    ? "recording"
    : lowered.includes("stop") || lowered.includes("cancel")
      ? "stopped"
      : "unknown"
  return { state, message }
}

/** Runs one Hex CLI command without a shell and returns a normalized result. */
export function runHex(hexPath: string, action: HexAction): Promise<HexResult> {
  const args = argsFor(action)
  return new Promise((resolve) => {
    execFile(hexPath, args, { timeout: 6000, maxBuffer: 256 * 1024 }, (error, stdout, stderr) => {
      const raw = `${stdout ?? ""}${stderr ? `\n${stderr}` : ""}`.trim()
      if (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT"
        resolve({
          ok: false,
          state: "error",
          message: missing
            ? `Hex CLI not found at "${hexPath}". Install Hex or set the plugin's hexPath option.`
            : error.message || `hex exited with an error`,
          raw: raw.slice(0, 2000),
        })
        return
      }
      const parsed = parse(raw, action)
      resolve({ ok: true, state: parsed.state, message: parsed.message, raw: raw.slice(0, 2000) })
    })
  })
}
