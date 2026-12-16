import { Index, onCleanup, Show, type Accessor } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { ControllerState, WindowMode } from "../contract"
import {
  isRowChecked,
  rowsFor,
  type AnswerState,
  type SwitcherState,
} from "./answer"
import { WINDOW_CSS } from "./styles"

export type HudProps = {
  state: Accessor<ControllerState | undefined>
  mode: Accessor<WindowMode>
  pending: Accessor<number>
  phase: Accessor<"idle" | "recording" | "finishing">
}

export function Hud(props: HudProps) {
  const ctrl = () => props.state()
  const online = () => !!ctrl()?.connected
  const paused = () => !!ctrl() && ctrl()?.enabled === false
  const show = () => paused() || props.mode() !== "normal" || online()
  const badge = () => {
    if (paused()) return "PAUSED"
    if (!online()) return "OFFLINE"
    return props.mode().toUpperCase()
  }
  const dotClass = () => {
    if (!online()) return "xb-dot xb-err"
    if (props.mode() === "dictating" && props.phase() === "finishing") return "xb-dot xb-busy"
    return "xb-dot xb-on"
  }

  return (
    <>
      <style>{WINDOW_CSS}</style>
      <Show when={show()}>
        <div class="xb-hud-wrap">
          <div
            class={
              "xb-hud" +
              (paused() ? " xb-paused" : "") +
              (!online() && !paused() ? " xb-offline" : "")
            }
          >
            <span class={dotClass()} />
            <span class="xb-brand">XBOX</span>
            <span class={"xb-mode xb-mode-" + badge().toLowerCase()}>{badge()}</span>

            <Show when={paused()}>
              <span class="xb-hint">
                Run <b>Xbox controller: Enable / pause controller</b> from the command palette to resume
              </span>
            </Show>

            <Show when={!paused() && !online()}>
              <span class="xb-hint">
                <Show
                  when={ctrl()?.source === "linux-js"}
                  fallback={<>Controller not detected · connect it and <b>press any button</b></>}
                >
                  Controller not detected · <b>{ctrl()?.device}</b>
                </Show>
              </span>
            </Show>

            <Show when={!paused() && online()}>
              <Show when={props.mode() === "normal"}>
                <Show when={props.pending() > 0}>
                  <span class="xb-pending">{props.pending()} PENDING</span>
                  <span class="xb-hint"><b>A</b> answer</span>
                </Show>
                <Show when={props.pending() === 0}>
                  <span class="xb-hint"><b>A</b> prompt</span>
                </Show>
                <span class="xb-hint"><b>X</b> dictate</span>
                <span class="xb-hint"><b>D-pad</b> tabs / scroll</span>
                <span class="xb-hint"><b>Y</b> switcher</span>
                <span class="xb-hint">hold <b>B</b> stop</span>
              </Show>

              <Show when={props.mode() === "answer"}>
                <span class="xb-hint"><b>D-pad</b> move</span>
                <span class="xb-hint"><b>A</b> select</span>
                <span class="xb-hint"><b>Y</b> submit</span>
                <span class="xb-hint"><b>X</b> dictate custom</span>
                <span class="xb-hint"><b>B</b> back</span>
              </Show>

              <Show when={props.mode() === "switcher"}>
                <span class="xb-hint"><b>D-pad</b> choose</span>
                <span class="xb-hint"><b>A</b> switch</span>
                <span class="xb-hint"><b>B</b> close</span>
              </Show>

              <Show when={props.mode() === "dictating"}>
                <Show
                  when={props.phase() === "finishing"}
                  fallback={
                    <span class="xb-hint">
                      <b>● REC</b> · <b>X</b> stop &amp; paste · <b>B</b> cancel
                    </span>
                  }
                >
                  <span class="xb-hint">Transcribing… keep this window focused</span>
                </Show>
              </Show>
            </Show>
          </div>
        </div>
      </Show>
    </>
  )
}

export type AnswerOverlayProps = {
  ui: Context["ui"]
  state: Accessor<AnswerState | null>
  onSubmit: () => void
  onBack: () => void
  onSelectRow: (index: number) => void
  onInputFocus: () => void
  onInput: (text: string) => void
  registerInput: (el: HTMLInputElement) => void
  onDispose: () => void
}

export function AnswerOverlay(props: AnswerOverlayProps) {
  const ui = props.ui
  onCleanup(() => props.onDispose())

  return (
    <Show when={props.state()}>
      {(current) => {
        const st = current
        const field = () => st().fields[st().fieldIndex]
        const rows = () => rowsFor(field(), st())
        const description = () => {
          const s = st()
          const progress = s.fields.length > 1 ? `Question ${s.fieldIndex + 1} of ${s.fields.length}` : "Question"
          return `${progress} · A select · Y submit · B back`
        }
        const typeHint = () => {
          const f = field()
          if (!f) return ""
          const base =
            f.type === "multiselect"
              ? "Pick any"
              : (f.options?.length ?? 0) > 0
                ? f.custom
                  ? "Pick one or type your own"
                  : "Pick one"
                : "Type your answer"
          return f.required ? `${base} · Required` : base
        }

        return (
          <ui.Dialog
            title={st().form.title || "Questions"}
            description={description()}
            size="large"
            footer={
              <div class="xb-answer-footer">
                <div class="xb-answer-keys">
                  <span class="xb-key"><kbd>▲▼</kbd> move</span>
                  <span class="xb-key"><kbd>◀▶</kbd> question</span>
                  <span class="xb-key"><kbd>A</kbd> select</span>
                  <span class="xb-key"><kbd>X</kbd> dictate</span>
                  <span class="xb-key"><kbd>Y</kbd> submit</span>
                  <span class="xb-key"><kbd>B</kbd> back</span>
                </div>
                <div class="xb-answer-actions">
                  <button type="button" class="xb-btn" onClick={props.onBack}>
                    Back
                  </button>
                  <button
                    type="button"
                    class="xb-btn xb-primary"
                    disabled={st().busy}
                    onClick={props.onSubmit}
                  >
                    {st().busy ? "Submitting…" : "Submit"}
                  </button>
                </div>
              </div>
            }
          >
            <div class="xb-answer">
              <div class="xb-answer-top">
                <span>{st().fields.length > 1 ? `${st().fieldIndex + 1} / ${st().fields.length}` : "Question"}</span>
                <span>{typeHint()}</span>
              </div>

              <Show when={field()}>
                {(f) => (
                  <>
                    <div class="xb-question-title">{f().title || f().key}</div>
                    <Show when={f().description}>
                      <div class="xb-question-desc">{f().description}</div>
                    </Show>
                  </>
                )}
              </Show>

              <div class="xb-options">
                <Index each={rows()}>
                  {(row, index) => {
                    const active = () => st().rowIndex === index
                    const checked = () => isRowChecked(row(), field(), st())
                    const isCustom = () => row().kind === "custom"
                    return (
                      <div
                        class={
                          "xb-option" +
                          (active() ? " xb-active" : "") +
                          (checked() ? " xb-checked" : "")
                        }
                        onClick={() => props.onSelectRow(index)}
                      >
                        <span
                          class={
                            "xb-mark" +
                            (field()?.type === "multiselect" ? " xb-square" : "") +
                            (checked() ? " xb-on" : "")
                          }
                        >
                          {checked() ? "✓" : ""}
                        </span>
                        <span class="xb-option-body">
                          <Show
                            when={isCustom()}
                            fallback={
                              <>
                                <span class="xb-option-label">{(row() as { label: string }).label}</span>
                                <Show when={(row() as { description?: string }).description}>
                                  <span class="xb-option-desc">
                                    {(row() as { description?: string }).description}
                                  </span>
                                </Show>
                              </>
                            }
                          >
                            <span class="xb-option-label">{(row() as { label: string }).label}</span>
                            <input
                              ref={(el) => props.registerInput(el)}
                              class="xb-custom-input"
                              type="text"
                              placeholder={(row() as { label: string }).label}
                              value={st().customText[field()?.key ?? ""] ?? ""}
                              onFocus={() => props.onInputFocus()}
                              onInput={(event) => props.onInput(event.currentTarget.value)}
                              onClick={(event) => event.stopPropagation()}
                            />
                          </Show>
                        </span>
                      </div>
                    )
                  }}
                </Index>
              </div>

              <Show when={st().error}>
                <div class="xb-answer-error">{st().error}</div>
              </Show>
            </div>
          </ui.Dialog>
        )
      }}
    </Show>
  )
}

export type SwitcherOverlayProps = {
  ui: Context["ui"]
  state: Accessor<SwitcherState | null>
  onPick: (index: number) => void
  onClose: () => void
  onDispose: () => void
}

export function SwitcherOverlay(props: SwitcherOverlayProps) {
  const ui = props.ui
  onCleanup(() => props.onDispose())

  return (
    <Show when={props.state()}>
      {(current) => {
        const st = current
        return (
          <ui.Dialog
            title="Switch session tab"
            description="D-pad ↑↓ choose · A switch · B close"
            size="normal"
            footer={
              <div class="xb-answer-footer">
                <div class="xb-answer-keys">
                  <span class="xb-key"><kbd>▲▼</kbd> choose</span>
                  <span class="xb-key"><kbd>A</kbd> switch</span>
                  <span class="xb-key"><kbd>B</kbd> close</span>
                </div>
                <div class="xb-answer-actions">
                  <button type="button" class="xb-btn" onClick={props.onClose}>
                    Close
                  </button>
                </div>
              </div>
            }
          >
            <div class="xb-switcher">
              <Index each={st().tabs}>
                {(tab, index) => (
                  <button
                    type="button"
                    class={"xb-switch-row" + (st().index === index ? " xb-active" : "")}
                    onClick={() => props.onPick(index)}
                  >
                    <span class="xb-switch-index">{String(index + 1).padStart(2, "0")}</span>
                    <span class="xb-switch-title">{tab().title}</span>
                    <Show when={tab().active}>
                      <span class="xb-switch-current">CURRENT</span>
                    </Show>
                  </button>
                )}
              </Index>
            </div>
          </ui.Dialog>
        )
      }}
    </Show>
  )
}
