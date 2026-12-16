import { Command, Slot, createKeyed, type Context } from "@opencode/plugin/gui"
import { createEffect, createSignal, onCleanup } from "solid-js"
import { ControllerBus, type ActionEvent, type WindowMode } from "../contract"
import {
  applySelect,
  buildAnswer,
  initAnswerState,
  moveField,
  moveRow,
  rowsFor,
  selectRow,
  setCustomEditing,
  setCustomText,
  type AnswerState,
  type FormInfo,
  type SwitcherState,
} from "./answer"
import { startPadPoller } from "./gamepad"
import { scrollCandidates, scrollTimeline, type ScrollKind } from "./scroll"
import { AnswerOverlay, Hud, SwitcherOverlay } from "./ui"

type LogLevel = "debug" | "info" | "warn" | "error"
type DialogHandle = { close(): void }
type DialogKind = "answer" | "switcher"

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

export const setupWindow = (ctx: Context) => {
  const bus = ctx.main(ControllerBus)

  const [mode, setModeSignal] = createSignal<WindowMode>("normal")
  const [answer, setAnswer] = createSignal<AnswerState | null>(null)
  const [switcher, setSwitcher] = createSignal<SwitcherState | null>(null)
  const [dictationPhase, setDictationPhase] = createSignal<"idle" | "recording" | "finishing">("idle")

  let dictationReturnMode: "normal" | "answer" = "normal"
  let customInputEl: HTMLInputElement | null = null
  let currentDialog: { kind: DialogKind; token: number; handle: DialogHandle } | null = null
  let dialogSeq = 0
  let lastScrollErrorToast = 0
  let disposed = false

  const log = (level: LogLevel, message: string, data?: unknown) => {
    try {
      const detail = data === undefined ? "" : typeof data === "string" ? data : JSON.stringify(data)
      void bus.log({ level, message, data: detail }).catch(() => {})
    } catch {
      // logging is best-effort
    }
  }

  const toast = (
    title: string,
    description?: string,
    variant: "default" | "success" | "error" | "loading" = "default",
    duration = 3500,
  ) => {
    ctx.toast.show({ title, description, variant, duration })
  }

  const server = () => {
    const direct = ctx.servers.get("sidecar")
    if (direct) return direct
    for (const id of ctx.servers.list()) {
      const candidate = ctx.servers.get(id)
      if (candidate?.builtin) return candidate
    }
    return undefined
  }
  const data = () => server()?.data

  const pendingForms = (): FormInfo[] => {
    const session = ctx.sessions.current()
    const d = data()
    if (!session || !d) return []
    try {
      const list = (d.session.form.list(session.id, session.location) ?? []) as unknown as FormInfo[]
      return list.filter((form) => form && form.sessionID === session.id)
    } catch {
      return []
    }
  }

  const questionForms = (): FormInfo[] => {
    const all = pendingForms()
    const questions = all.filter((form) => {
      const kind = form.metadata && (form.metadata as Record<string, unknown>).kind
      return kind === "question"
    })
    return questions.length > 0 ? questions : all
  }

  const sessionHasPending = (sessionID: string) => {
    const d = data()
    if (!d) return false
    try {
      const forms = d.session.form.list(sessionID) ?? []
      if (forms.some((form) => form && (form as { sessionID?: string }).sessionID === sessionID)) return true
      const permissions = d.session.permission.list(sessionID) ?? []
      return permissions.length > 0
    } catch {
      return false
    }
  }

  const reportState = async () => {
    try {
      await bus.reportState({
        mode: mode(),
        pendingQuestions: pendingForms().length,
        tabs: ctx.tabs.list().length,
      })
    } catch {
      // main may be reloading
    }
  }

  const setMode = (next: WindowMode) => {
    if (mode() !== next) {
      setModeSignal(next)
      log("info", "mode changed", { mode: next })
    }
    void reportState()
  }

  /* ---------------- dialog lifecycle ---------------- */

  function disposeDialog(token: number) {
    const current = currentDialog
    if (!current || current.token !== token) return
    currentDialog = null
    if (current.kind === "answer") {
      setAnswer(null)
      customInputEl = null
      if (mode() === "dictating" && dictationReturnMode === "answer") {
        void bus.hex({ action: "cancel" }).catch(() => {})
        setDictationPhase("idle")
        setMode("normal")
        return
      }
      if (mode() === "answer") setMode("normal")
    } else {
      setSwitcher(null)
      if (mode() === "switcher") setMode("normal")
    }
  }

  function closeAnswerOverlay() {
    const current = currentDialog
    currentDialog = null
    if (current?.kind === "answer") current.handle.close()
    setAnswer(null)
    customInputEl = null
    if (mode() === "answer") setMode("normal")
  }

  function closeSwitcherOverlay() {
    const current = currentDialog
    currentDialog = null
    if (current?.kind === "switcher") current.handle.close()
    setSwitcher(null)
    if (mode() === "switcher") setMode("normal")
  }

  function focusCustomInput() {
    setTimeout(() => {
      if (!customInputEl || !customInputEl.isConnected) return
      customInputEl.focus()
      const length = customInputEl.value.length
      try {
        customInputEl.setSelectionRange(length, length)
      } catch {
        // some input types do not support selection ranges
      }
    }, 30)
  }

  /* ---------------- tabs ---------------- */

  function cycleTab(direction: number) {
    const tabs = ctx.tabs.list()
    if (tabs.length < 2) return
    const activeIndex = tabs.findIndex((tab) => tab.active)
    const base = activeIndex < 0 ? 0 : activeIndex
    const next = tabs[(base + direction + tabs.length) % tabs.length]
    if (!next) return
    ctx.tabs.focus(next.key)
    log("debug", "tab focus", { direction, key: next.key, total: tabs.length })
  }

  function jumpAttention(direction: number) {
    const tabs = ctx.tabs.list()
    if (tabs.length < 2) {
      toast("Xbox controller", "Only one tab is open", "default", 2000)
      return
    }
    const activeIndex = tabs.findIndex((tab) => tab.active)
    const base = activeIndex < 0 ? 0 : activeIndex
    for (let step = 1; step < tabs.length; step++) {
      const candidate = tabs[(base + direction * step + tabs.length * 2) % tabs.length]
      if (!candidate || candidate.key === tabs[base]?.key) continue
      const sessionID = candidate.session?.id
      if (!sessionID) continue
      if (sessionHasPending(sessionID)) {
        ctx.tabs.focus(candidate.key)
        log("info", "attention jump", { direction, key: candidate.key, sessionID })
        toast("Tab needs attention", candidateTitle(candidate), "default", 2200)
        return
      }
    }
    toast("No other tab needs attention", "Pending forms or permissions appear here", "default", 2400)
  }

  function candidateTitle(tab: { session?: { id: string } }) {
    const sessionID = tab.session?.id
    if (!sessionID) return "New session draft"
    try {
      return data()?.session.get(sessionID)?.title?.trim() || `Session ${sessionID.slice(-6)}`
    } catch {
      return `Session ${sessionID.slice(-6)}`
    }
  }

  /* ---------------- scroll ---------------- */

  function handleScroll(kind: ScrollKind) {
    const result = scrollTimeline(kind)
    if (!result.ok) {
      log("warn", "scroll failed", { kind, error: result.error, candidates: result.candidates.slice(0, 6) })
      if (Date.now() - lastScrollErrorToast > 6000) {
        lastScrollErrorToast = Date.now()
        toast("Could not scroll the timeline", "Run “Xbox controller: Log debug context” and check the log", "error", 4500)
      }
      return
    }
    log("debug", "scroll", { kind, ...result })
  }

  /* ---------------- answer overlay ---------------- */

  async function openAnswer() {
    if (mode() !== "normal" || currentDialog) return
    const session = ctx.sessions.current()
    const d = data()
    if (!session || !d) {
      toast("Xbox controller", "Open a session first", "default", 2200)
      return
    }
    try {
      await d.session.form.sync(session.id, session.location)
    } catch {
      // the store still holds whatever arrived through events
    }
    if (mode() !== "normal" || currentDialog) return

    const forms = questionForms()
    if (forms.length === 0) {
      ctx.screen.current()?.composer.focus()
      toast("No pending question", "Prompt focused — press X to dictate", "default", 2400)
      return
    }

    const first = forms[0]!
    const state = initAnswerState(first)
    if (state.fields.length === 0) {
      toast("Unsupported question", "This form has no answerable fields", "error", 3200)
      return
    }

    setAnswer(state)
    setMode("answer")
    const token = ++dialogSeq
    const handle = ctx.dialogs.open(() => (
      <AnswerOverlay
        ui={ctx.ui}
        state={answer}
        onSubmit={() => void answerSubmit()}
        onBack={() => {
          closeAnswerOverlay()
          toast("Question left pending", "Press A to reopen it", "default", 2200)
        }}
        onSelectRow={(index) => answerSelectRow(index)}
        onInputFocus={() => answerInputFocus()}
        onInput={(text) => answerInput(text)}
        registerInput={(el) => {
          customInputEl = el
        }}
        onDispose={() => disposeDialog(token)}
      />
    ))
    currentDialog = { kind: "answer", token, handle }
    log("info", "answer overlay opened", {
      formID: state.form.id,
      title: state.form.title,
      fields: state.fields.map((field) => ({
        key: field.key,
        type: field.type,
        options: field.options?.length ?? 0,
        custom: !!field.custom,
        required: !!field.required,
      })),
    })
  }

  function answerMoveRow(delta: number) {
    const s = answer()
    if (!s || s.busy) return
    setAnswer(moveRow(s, delta))
  }

  function answerMoveField(delta: number) {
    const s = answer()
    if (!s || s.busy) return
    setAnswer(moveField(s, delta))
  }

  function answerSelectCurrent() {
    const s = answer()
    if (!s || s.busy) return
    const field = s.fields[s.fieldIndex]
    if (!field) return
    const row = rowsFor(field, s)[s.rowIndex]
    const next = applySelect(s)
    setAnswer(next)
    if (row?.kind === "custom") focusCustomInput()
  }

  function answerSelectRow(index: number) {
    const s = answer()
    if (!s || s.busy) return
    const field = s.fields[s.fieldIndex]
    if (!field) return
    const row = rowsFor(field, s)[index]
    const next = selectRow(s, index)
    setAnswer(next)
    if (row?.kind === "custom") focusCustomInput()
  }

  function answerInputFocus() {
    const s = answer()
    if (!s) return
    const field = s.fields[s.fieldIndex]
    if (!field) return
    const rows = rowsFor(field, s)
    const customIndex = rows.findIndex((row) => row.kind === "custom")
    const withRow = customIndex >= 0 ? { ...s, rowIndex: customIndex } : s
    setAnswer(setCustomEditing(withRow))
  }

  function answerInput(text: string) {
    const s = answer()
    if (!s) return
    setAnswer(setCustomText(s, text))
  }

  async function answerSubmit() {
    const s = answer()
    if (!s || s.busy) return
    const result = buildAnswer(s)
    if (!result.answer) {
      setAnswer({ ...s, error: result.error ?? "Invalid answer" })
      return
    }
    const d = data()
    if (!d) {
      setAnswer({ ...s, error: "OpenCode server is not ready" })
      return
    }
    setAnswer({ ...s, busy: true, error: "" })
    try {
      await d.session.form.reply({
        sessionID: s.form.sessionID,
        formID: s.form.id,
        answer: result.answer,
      })
      log("info", "form replied", { formID: s.form.id, answer: result.answer })
      closeAnswerOverlay()
      toast("Answer submitted", s.form.title || "Question resolved", "success", 2500)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log("error", "form.reply failed", { formID: s.form.id, message })
      setAnswer({ ...s, busy: false, error: `Could not submit: ${message}` })
    }
  }

  /* ---------------- switcher overlay ---------------- */

  function openSwitcher() {
    if (mode() !== "normal" || currentDialog) return
    const tabs = ctx.tabs.list()
    if (tabs.length < 2) {
      toast("Xbox controller", "Only one tab is open", "default", 2000)
      return
    }
    const index = Math.max(
      0,
      tabs.findIndex((tab) => tab.active),
    )
    setSwitcher({
      tabs: tabs.map((tab) => ({
        key: tab.key,
        title: candidateTitle(tab as { session?: { id: string } }),
        active: !!tab.active,
      })),
      index,
    })
    setMode("switcher")
    const token = ++dialogSeq
    const handle = ctx.dialogs.open(() => (
      <SwitcherOverlay
        ui={ctx.ui}
        state={switcher}
        onPick={(picked) => selectSwitcher(picked)}
        onClose={() => closeSwitcherOverlay()}
        onDispose={() => disposeDialog(token)}
      />
    ))
    currentDialog = { kind: "switcher", token, handle }
    log("info", "switcher opened", { tabs: tabs.length, index })
  }

  function moveSwitcher(delta: number) {
    const s = switcher()
    if (!s || s.tabs.length === 0) return
    const index = (s.index + delta + s.tabs.length) % s.tabs.length
    setSwitcher({ ...s, index })
  }

  function selectSwitcher(index?: number) {
    const s = switcher()
    if (!s) return
    const targetIndex = index ?? s.index
    const tab = s.tabs[targetIndex]
    if (tab) {
      ctx.tabs.focus(tab.key)
      log("info", "switcher focus", { key: tab.key, title: tab.title })
    }
    closeSwitcherOverlay()
  }

  /* ---------------- dictation ---------------- */

  function endDictation() {
    setDictationPhase("idle")
    const back = dictationReturnMode
    if (mode() === "dictating") setMode(back)
    if (back === "answer" && answer()) focusCustomInput()
  }

  function finishDictation(pasted: boolean) {
    endDictation()
    if (pasted) toast("Dictation finished", "Transcript pasted at the cursor", "success", 2000)
    else toast("Hex is still transcribing", "Wait a moment before changing tabs", "default", 3500)
  }

  async function startDictation(returnMode: "normal" | "answer", focusTarget: () => void) {
    if (disposed) return
    dictationReturnMode = returnMode
    setDictationPhase("recording")
    setMode("dictating")
    focusTarget()
    await sleep(45)
    try {
      await bus.focusSelf()
    } catch {
      // if the window is already focused this is harmless
    }
    await sleep(25)
    const res = await bus.hex({ action: "toggle" })
    log(res.ok ? "info" : "error", "hex dictation start", {
      ok: res.ok,
      state: res.state,
      message: res.message,
      raw: res.raw.slice(0, 240),
    })
    if (!res.ok) {
      endDictation()
      toast("Hex dictation failed", res.message || "Is Hex running?", "error", 5000)
    }
  }

  async function stopDictation() {
    if (dictationPhase() !== "recording") return
    setDictationPhase("finishing")
    const res = await bus.hex({ action: "toggle" })
    log(res.ok ? "info" : "error", "hex dictation stop", {
      ok: res.ok,
      state: res.state,
      message: res.message,
      raw: res.raw.slice(0, 240),
    })
    if (!res.ok) {
      endDictation()
      toast("Hex dictation failed", res.message || "Could not stop dictation", "error", 5000)
      return
    }

    const started = Date.now()
    await sleep(750)
    while (Date.now() - started < 25000 && !disposed) {
      const status = await bus.hex({ action: "status" })
      log("debug", "hex status poll", { ok: status.ok, state: status.state, message: status.message })
      if (status.ok && status.state === "idle") {
        finishDictation(true)
        return
      }
      await sleep(320)
    }
    if (!disposed) finishDictation(false)
  }

  async function cancelDictation() {
    if (mode() !== "dictating" || dictationPhase() !== "recording") return
    const res = await bus.hex({ action: "cancel" })
    log(res.ok ? "info" : "warn", "hex dictation cancel", {
      ok: res.ok,
      state: res.state,
      message: res.message,
    })
    endDictation()
    toast("Dictation cancelled", "Nothing was pasted", "default", 2000)
  }

  function toggleDictate() {
    if (mode() === "dictating") {
      void stopDictation()
      return
    }
    if (mode() === "normal") {
      void startDictation("normal", () => ctx.screen.current()?.composer.focus())
      return
    }
    if (mode() === "answer") {
      const s = answer()
      if (!s || s.busy) return
      const field = s.fields[s.fieldIndex]
      if (!field) return
      const rows = rowsFor(field, s)
      const row = rows[s.rowIndex]
      if (!row || row.kind !== "custom") {
        toast("Dictate a custom answer", "Move to “Type your own answer…” first", "default", 2800)
        return
      }
      setAnswer(setCustomEditing(s))
      focusCustomInput()
      void startDictation("answer", focusCustomInput)
    }
  }

  /* ---------------- session actions ---------------- */

  async function interruptSession() {
    const session = ctx.sessions.current()
    const srv = server()
    if (!session || !srv) return
    try {
      const result = await srv.client.session.interrupt({ sessionID: session.id, resume: false })
      log("info", "session interrupt", { sessionID: session.id, interrupted: result.interrupted })
      toast(
        result.interrupted ? "Run interrupted" : "Nothing to interrupt",
        result.interrupted ? undefined : "The current session is not running",
        "default",
        2000,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log("error", "session interrupt failed", { sessionID: session.id, message })
      toast("Could not interrupt the run", message, "error", 4000)
    }
  }

  function showHelp() {
    toast(
      "Xbox controller map",
      "Normal: D-pad ←→ tabs · ↑↓ scroll · LT/RT page · A answer/prompt · X dictate · Y switcher · LB/RB attention · View next window · L3/R3 top/latest · hold B stop · hold Menu pause.  Answer: D-pad move/change question · A select · X dictate custom · Y submit · B back.",
      "default",
      8000,
    )
  }

  /* ---------------- action router ---------------- */

  async function handleAction(event: ActionEvent) {
    const name = event.name
    const before = mode()
    log("debug", "action", { name, mode: before })
    try {
      switch (name) {
        case "tab.prev":
          cycleTab(-1)
          break
        case "tab.next":
          cycleTab(1)
          break
        case "scroll.line.up":
          handleScroll("line.up")
          break
        case "scroll.line.down":
          handleScroll("line.down")
          break
        case "scroll.page.up":
          handleScroll("page.up")
          break
        case "scroll.page.down":
          handleScroll("page.down")
          break
        case "scroll.top":
          handleScroll("top")
          break
        case "scroll.bottom":
          handleScroll("bottom")
          break
        case "attention.prev":
          jumpAttention(-1)
          break
        case "attention.next":
          jumpAttention(1)
          break
        case "answer.open":
          await openAnswer()
          break
        case "answer.prev":
          answerMoveRow(-1)
          break
        case "answer.next":
          answerMoveRow(1)
          break
        case "answer.prevField":
          answerMoveField(-1)
          break
        case "answer.nextField":
          answerMoveField(1)
          break
        case "answer.select":
          answerSelectCurrent()
          break
        case "answer.submit":
          await answerSubmit()
          break
        case "answer.back":
          closeAnswerOverlay()
          toast("Question left pending", "Press A to reopen it", "default", 2200)
          break
        case "dictate.toggle":
          toggleDictate()
          break
        case "dictate.cancel":
          await cancelDictation()
          break
        case "session.interrupt":
          await interruptSession()
          break
        case "switcher.open":
          openSwitcher()
          break
        case "switcher.prev":
          moveSwitcher(-1)
          break
        case "switcher.next":
          moveSwitcher(1)
          break
        case "switcher.select":
          selectSwitcher()
          break
        case "switcher.close":
          closeSwitcherOverlay()
          break
        case "help.toggle":
          showHelp()
          break
        case "notice.onlyWindow":
          toast("Xbox controller", "Only one OpenCode window is open", "default", 2200)
          break
        default:
          log("warn", "unknown action", { name, mode: before })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log("error", "action failed", { name, message })
      toast("Xbox controller error", `${name}: ${message}`, "error", 5000)
    }
  }

  /* ---------------- wiring ---------------- */

  // Keep pending forms and permissions available for the active session and for attention jumps.
  createEffect(() => {
    const session = ctx.sessions.current()
    const d = data()
    if (!session || !d) return
    void d.session.form.sync(session.id, session.location).catch(() => {})
    void d.session.permission.sync(session.id).catch(() => {})
  })

  createEffect(() => {
    const d = data()
    const tabs = ctx.tabs.list()
    if (!d) return
    for (const tab of tabs) {
      const sessionID = tab.session?.id
      if (!sessionID) continue
      void d.session.form.sync(sessionID).catch(() => {})
      void d.session.permission.sync(sessionID).catch(() => {})
    }
  })

  createKeyed(
    () => data(),
    (d) => {
      const offs = [
        d.on("form.created", (event: any) => {
          const form = event?.data?.form as FormInfo | undefined
          if (!form) return
          const session = ctx.sessions.current()
          if (!session || form.sessionID !== session.id) return
          log("info", "event form.created", {
            formID: form.id,
            kind: form.metadata && (form.metadata as Record<string, unknown>).kind,
            title: form.title,
          })
          toast("Question ready", "Press A on the controller to answer", "default", 4200)
        }),
        d.on("form.replied", (event: any) => {
          const id = event?.data?.id
          const current = answer()
          if (!id || !current || current.form.id !== id || current.busy) return
          if (currentDialog?.kind === "answer") {
            closeAnswerOverlay()
            toast("Question resolved", undefined, "default", 2200)
          }
        }),
        d.on("form.cancelled", (event: any) => {
          const id = event?.data?.id
          const current = answer()
          if (!id || !current || current.form.id !== id) return
          if (currentDialog?.kind === "answer") {
            closeAnswerOverlay()
            toast("Question dismissed", undefined, "default", 2200)
          }
        }),
      ]
      onCleanup(() => {
        for (const off of offs) {
          try {
            off()
          } catch {
            // ignore
          }
        }
      })
    },
  )

  const offAction = bus.on("action", (event) => {
    void handleAction(event)
  })

  // Windows, macOS, and Linux without a js device: read the controller here and forward edges to main's engine.
  const stopPad = startPadPoller({
    active: () => {
      const state = bus.state()
      return state?.source === "gamepad" && state.enabled
    },
    onEdge: (edge) => {
      void bus.input(edge).catch(() => {})
    },
    onStatus: (connected, name) => {
      void bus.padStatus({ connected, name }).catch(() => {})
    },
  })

  ctx.add(Slot, {
    at: "window.bottom",
    render: () => (
      <Hud
        state={() => bus.state()}
        mode={mode}
        pending={() => pendingForms().length}
        phase={dictationPhase}
      />
    ),
  })

  ctx.add(Command, () => ({
    id: "toggle",
    title: "Xbox controller: Enable / pause controller",
    keywords: "xbox gamepad controller pause resume",
    run: async () => {
      try {
        const current = bus.state()
        const next = !(current?.enabled ?? true)
        await bus.setEnabled({ enabled: next })
        toast(
          next ? "Xbox controller enabled" : "Xbox controller paused",
          next ? "Controller input is live in the focused window" : "Run this command again to resume",
          "default",
          2200,
        )
      } catch (error) {
        toast("Xbox controller", String(error), "error", 4000)
      }
    },
  }))

  ctx.add(Command, () => ({
    id: "answer",
    title: "Xbox controller: Answer pending question",
    keywords: "xbox gamepad question form answer overlay",
    run: () => {
      void openAnswer()
    },
  }))

  ctx.add(Command, () => ({
    id: "debug",
    title: "Xbox controller: Log debug context",
    keywords: "xbox gamepad debug scroll dom candidates",
    run: () => {
      const session = ctx.sessions.current()
      log("info", "debug context", {
        mode: mode(),
        sessionID: session?.id,
        tabs: ctx.tabs.list().length,
        pendingForms: pendingForms().map((form) => ({
          id: form.id,
          title: form.title,
          kind: form.metadata && (form.metadata as Record<string, unknown>).kind,
          fields: form.fields?.length ?? 0,
        })),
        fieldsAnswerable: answer()?.fields.length,
        activeElement: document.activeElement?.tagName,
        scrollCandidates: scrollCandidates(),
      })
      toast("Debug context logged", "See xbox-controller.log in the OS temp folder (or OPENCODE_XBOX_LOG)", "default", 2400)
    },
  }))

  const probeTimer = setTimeout(() => {
    log("info", "initial scroll probe", {
      candidates: scrollCandidates(),
      url: location.pathname,
      tabs: ctx.tabs.list().map((tab) => ({
        key: tab.key,
        active: !!tab.active,
        sessionID: tab.session?.id,
        title: candidateTitle(tab as { session?: { id: string } }),
      })),
      hud: !!document.querySelector(".xb-hud"),
      state: bus.state(),
      activeElement: document.activeElement?.tagName,
    })
  }, 3200)

  onCleanup(() => {
    disposed = true
    clearTimeout(probeTimer)
    offAction()
    stopPad()
    if (mode() === "dictating") {
      void bus.hex({ action: "cancel" }).catch(() => {})
    }
    const current = currentDialog
    currentDialog = null
    current?.handle.close()
  })
}
