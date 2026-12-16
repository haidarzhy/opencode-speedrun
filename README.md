# OpenCode × Xbox controller

An OpenCode Desktop plugin that lets you drive OpenCode with an Xbox controller: switch session tabs, scroll the transcript, answer `question` tool prompts, and dictate with [Hex](https://hex.inc) — without touching the keyboard or mouse.

Built and tested live against **OpenCode Desktop 2.5.1** on Linux (Wayland) with an **Xbox Series X|S** controller and **Hex 3.8.1**.

![Plan artifact](docs/controller-plan.html)

## What works today (P0)

All of the following were exercised with the physical controller on OpenCode Desktop 2.5.1:

| Feature | Binding | Status |
| --- | --- | --- |
| Previous / next session tab | `D-pad ←` / `D-pad →` | Live-tested |
| Scroll transcript up / down | `D-pad ↑` / `D-pad ↓` (hold repeats) | Live-tested |
| Page up / page down | `LT` / `RT` | Live-tested |
| Jump to top / latest | `L3` / `R3` | Bottom edge tested live |
| Tab switcher overlay | `Y` (tap) | Live-tested |
| Jump to next tab needing attention | `LB` / `RB` | Live-tested with pending question |
| Answer pending question | `A` on the normal layer | Live-tested, including multi-select + custom answer |
| Dictate into prompt | `X` to start, `X` to stop & paste | Live-tested |
| Dictate a custom answer inside the overlay | `X` on the “Type your own answer…” row | Live-tested |
| Leave question pending | `B` in answer mode | Implemented, back path exercised via overlay close |
| Interrupt current run | hold `B` 0.6 s in normal mode | Engine unit-covered, not live-tested (would interrupt this session) |
| Pause / resume controller | hold `Menu` 1.2 s; resume via command palette | Implemented |
| Next OpenCode window | `View` | Implemented (single-window host during tests) |
| Help HUD | tap `Menu` | Implemented |

### Recommended controller map

**Normal**

- `D-pad ← / →` — previous / next session tab
- `D-pad ↑ / ↓` — scroll one step up / down (hold to repeat)
- `LT / RT` — page up / page down
- `LB / RB` — previous / next tab with a pending form or permission
- `A` — answer a pending question; if none, focus the prompt
- `X` — start / stop Hex dictation in the prompt
- `Y` (tap) — session-tab switcher
- hold `B` (0.6 s) — interrupt the current run
- `L3 / R3` — jump to top / latest
- `View` — cycle OpenCode windows
- `Menu` (tap) — key map toast; hold `Menu` (1.2 s) — pause controller

**Answer overlay**

- `D-pad ↑ / ↓` — move between options / fields
- `D-pad ← / →` — previous / next question
- `A` — select option, toggle multi-select, or focus “Type your own answer…”
- `X` — Hex dictation into the custom-answer input
- `Y` — submit all answers
- `B` — close overlay and leave the question pending

**Dictating**

- `X` — stop recording, transcribe, paste at the cursor
- `B` — cancel recording
- All other buttons are ignored until transcription finishes.

The controller only acts when an OpenCode window is focused. This prevents stray inputs while the controller is used in another app.

## Install (local development)

Requirements: OpenCode Desktop 2.5.x, Node 20+, an Xbox controller exposed as `/dev/input/js0`, and the `hex` CLI in `PATH` (or configured via `hexPath`).

```sh
npm install
npm run build
```

Add the plugin directory to `~/.config/opencode/opencode.json` (or `.jsonc`), preserving existing entries:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-xbox"]
}
```

The desktop app loads GUI plugins from the global OpenCode config. Changes to the config reload the plugin; rebuilding `dist/gui-experimental.cjs` reloads the GUI in every window and in the main process.

For watch mode:

```sh
npm run watch
```

### Plugin options

Pass via the object form of the plugin entry:

```jsonc
{
  "plugins": [
    {
      "package": "/absolute/path/to/opencode-xbox",
      "options": {
        "device": "/dev/input/js0",
        "hexPath": "hex"
      }
    }
  ]
}
```

Environment overrides: `OPENCODE_XBOX_DEVICE`, `OPENCODE_HEX_PATH`, `OPENCODE_XBOX_LOG`.

## Usage notes

- Focus an OpenCode window before using the controller. The HUD strip at the bottom of the window shows controller connection, current mode and pending questions.
- Open the command palette (`Ctrl+P`) to find:
  - `Xbox controller: Enable / pause controller`
  - `Xbox controller: Answer pending question`
  - `Xbox controller: Log debug context`
- Hold `Menu` to pause controller input if you want to use the controller for something else. Resume from the command palette.
- Pending questions are answered through OpenCode's Forms API (`session.form.reply`), so the native question UI settles the same way as a click. Forms remain the source of truth.
- Dictation uses `hex dictation toggle --json` / `status --json` / `cancel --json`; the plugin focuses the OpenCode window and the target input before starting Hex, then waits for Hex to finish transcribing before releasing controller input.

## How it is built

```
src/
├─ index.ts          Minimal server part (Plugin.define id: "xbox-controller")
├─ gui.tsx           Plugin.define({ setup, main })
├─ contract.ts       Typed Ipc contract "xbox-controller.bus"
├─ main/
│  ├─ index.ts       Main setup: provider, routing, window cycling, Hex bridge
│  ├─ gamepad.ts     /dev/input/js0 reader (8-byte js_event parser, reconnect)
│  ├─ engine.ts      Mode-aware bindings, repeat, hold, tap actions
│  └─ hex.ts         Safe execFile bridge to Hex CLI
└─ window/
   ├─ index.tsx      Setup, action router, overlays, HUD wiring, commands
   ├─ answer.ts      Pure form/overlay state machine + answer builder
   ├─ ui.tsx         HUD, AnswerOverlay, SwitcherOverlay (Solid JSX)
   ├─ scroll.ts      Isolated DOM adapter for the timeline viewport
   └─ styles.ts      HUD and overlay styles
```

- **Electron main process** owns the hardware stream, binding engine, window routing and Hex child processes. One instance for the whole app.
- **Each OpenCode window** owns OpenCode context: tabs, composer focus, timeline DOM, pending forms, overlays and HUD.
- **OpenCode server** owns sessions, forms and runs.
- **Hex** owns audio capture, transcription and paste.

The GUI plugin API is marked experimental upstream (`gui-experimental`); this project targets OpenCode 2.5.x and keeps the app-facing calls small.

### Timeline scrolling

OpenCode does not expose a documented timeline scroll API. `src/window/scroll.ts` isolates the one DOM-coupled piece: it selects the visible, scrollable content viewport (currently `div.scroll-view__viewport` on 2.5.1) by geometry and message markers, then calls `scrollBy` / `scrollTo`. If a future app update breaks it, only this file should need a selector update. `Xbox controller: Log debug context` logs the current candidates.

### Why `js0`

On Linux the controller is read directly from `/dev/input/js0` with Node's `fs` stream in the main process — no native addon. The reader ignores initial device state dumps, handles trigger hysteresis, D-pad hat axes, disconnects and reconnects. Other platforms would need additional input adapters behind the same normalized events.

## Live verification log

The first live run verified:

1. **Answer loop** — `A` opened the controller overlay for a real `question` tool call; `D-pad` + `A` selected, `Y` submitted, and the tool received the answer.
2. **Scroll + prompt dictation + answer** — D-pad scrolling moved the timeline (72 px line steps, 85% page steps, hold repeat), `X` started/stopped Hex and pasted dictated text into the composer, then the question was answered by controller.
3. **Tabs, switcher, attention** — with multiple tabs open, `D-pad ←/→` switched tabs, `Y` opened the switcher (select with `A`, close with `B`), and `LB/RB` jumped from another tab to the tab with a pending question.
4. **Multi-select + custom dictation** — a two-question form with a multi-select field and custom rows: toggled options with `A`, dictated a custom answer into the overlay input with `X`, and submitted with `Y`.

## Plan & roadmap

See [`docs/controller-plan.html`](docs/controller-plan.html) for the full interaction spec, alternative binding schemes, feasibility matrix and architecture.

Next: advanced action layer to invoke skills, toggle sidebars/panels, open review/terminal, switch models/agents, and a controller-driven command/skill palette (planned as hold-`Y` actions overlay).

## License

MIT — see [LICENSE](LICENSE).
