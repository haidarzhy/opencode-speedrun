# OpenCode × Xbox controller

An OpenCode Desktop plugin that lets you drive OpenCode with an Xbox controller: switch session tabs, scroll the transcript, answer `question` tool prompts, and dictate with Hex — without touching the keyboard or mouse.

Works on **Windows, macOS and Linux**. Built and tested live against **OpenCode Desktop 2.5.1** on Linux (Wayland) with an **Xbox Series X|S** controller and **Hex 3.8.1**. See [`docs/controller-plan.html`](docs/controller-plan.html) for the interaction spec.

## Install

One command per machine. It installs from this GitHub repository into your global OpenCode setup, so every window gets it:

```sh
opencode plugin add github:haidarzhy/opencode-speedrun
opencode plugin list
```

Restart OpenCode Desktop, focus a window, and **press any button** on the controller: browsers and Electron only reveal a gamepad after its first button press.

To update a machine, run `opencode plugin update`, or remove and add the plugin again. The built bundle `dist/gui-experimental.cjs` is committed, so no build step runs on install.

| Platform | Controller input | Notes |
| --- | --- | --- |
| Windows 10/11 | Gamepad API (XInput) | USB, Xbox Wireless Adapter or Bluetooth. Nothing else to install. |
| macOS | Gamepad API (GameController) | Bluetooth or USB. |
| Linux | `/dev/input/js0` when present, else the Gamepad API | The joystick reader is the live-tested path; your user needs read access to the device. |

Dictation (`X`) needs the `hex` CLI on `PATH` or set through `hexPath`. Without it, everything else works and `X` shows a “Hex CLI not found” toast.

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
| Interrupt current run | hold `B` 0.6 s in normal mode | Engine unit-tested (`npm test`), not live-tested (would interrupt this session) |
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

## Local development

Requirements: OpenCode Desktop 2.5.x and Node 20+.

```sh
git clone https://github.com/haidarzhy/opencode-speedrun.git
cd opencode-speedrun
npm install
npm run compile
npm test
```

Point the global config at the checkout instead of the GitHub install, preserving existing entries. The config is `~/.config/opencode/opencode.json` (or `.jsonc`); on Windows that is `%USERPROFILE%\.config\opencode\opencode.json`. Use forward slashes in Windows paths:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["C:/Users/you/code/opencode-speedrun"]
}
```

Commit the rebuilt `dist/gui-experimental.cjs` with every source change: GitHub installs use it as is.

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
      "package": "github:haidarzhy/opencode-speedrun",
      "options": {
        "input": "auto",
        "device": "/dev/input/js0",
        "hexPath": "hex"
      }
    }
  ]
}
```

- `input`: `auto` (default) uses the Linux joystick device when it exists and the Gamepad API everywhere else; `gamepad` or `linux-js` forces one.
- `device`: Linux joystick device for `linux-js`.
- `hexPath`: path to the Hex CLI, e.g. a full path on a machine where it is not on `PATH`.

Environment overrides: `OPENCODE_XBOX_INPUT`, `OPENCODE_XBOX_DEVICE`, `OPENCODE_HEX_PATH`, `OPENCODE_XBOX_LOG` (default: `<os temp dir>/opencode/xbox-controller.log`).

## Usage notes

- Focus an OpenCode window before using the controller. The HUD strip at the bottom of the window shows controller connection, current mode and pending questions.
- Open the command palette (`Ctrl+P`) to find:
  - `Xbox controller: Enable / pause controller`
  - `Xbox controller: Answer pending question`
  - `Xbox controller: Log debug context` (writes to the log file above)
- Hold `Menu` to pause controller input if you want to use the controller for something else. Resume from the command palette.
- Pending questions are answered through OpenCode's Forms API (`session.form.reply`), so the native question UI settles the same way as a click. Forms remain the source of truth.
- Dictation uses `hex dictation toggle --json` / `status --json` / `cancel --json`; the plugin focuses the OpenCode window and the target input before starting Hex, then waits for Hex to finish transcribing before releasing controller input.

## How it is built

```
src/
├─ index.ts          Minimal server part (Plugin.define id: "opencode-speedrun")
├─ gui.tsx           Plugin.define({ setup, main })
├─ contract.ts       Typed Ipc contract "xbox-controller.bus"
├─ main/
│  ├─ index.ts       Main setup: provider, routing, window cycling, Hex bridge
│  ├─ gamepad.ts     Linux /dev/input/js0 reader (8-byte js_event parser, reconnect)
│  ├─ engine.ts      Mode-aware bindings, repeat, hold, tap actions
│  └─ hex.ts         Safe execFile bridge to Hex CLI
└─ window/
   ├─ index.tsx      Setup, action router, overlays, HUD wiring, commands
   ├─ gamepad.ts     Cross-platform Gamepad API reader (polls while focused)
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

### Controller input

Two readers produce the same normalized press/release events for the binding engine in the main process, and neither needs a native addon:

- **Gamepad API** (`src/window/gamepad.ts`), used on Windows, macOS, and Linux without a js device. The focused OpenCode window polls `navigator.getGamepads()` with the W3C standard mapping and forwards edges to main over the bus. Electron gets XInput on Windows and GameController on macOS for free. Held controls are released when the window loses focus.
- **Linux joystick** (`src/main/gamepad.ts`), the live-tested path on Linux. The main process reads `/dev/input/js0` with Node's `fs` stream, ignores the initial state dump, and handles trigger hysteresis, D-pad hat axes, disconnects and reconnects.

The `input` option picks one; `auto` prefers the Linux device when it exists.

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
