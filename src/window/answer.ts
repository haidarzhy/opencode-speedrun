export type FormOption = { value: string; label: string; description?: string }

export type FormField = {
  key: string
  type: string
  title?: string
  description?: string
  required?: boolean
  hidden?: boolean
  options?: FormOption[]
  custom?: boolean
  default?: string | number | boolean | string[]
  placeholder?: string
}

export type FormInfo = {
  id: string
  sessionID: string
  title: string
  metadata?: Record<string, unknown>
  fields: FormField[]
}

export type AnswerValue = string | number | boolean | string[]

export type Row =
  | { kind: "option"; value: string | number | boolean; label: string; description?: string }
  | { kind: "custom"; label: string }

export type AnswerState = {
  form: FormInfo
  fields: FormField[]
  fieldIndex: number
  rowIndex: number
  values: Record<string, AnswerValue | undefined>
  customChoice: Record<string, boolean>
  customText: Record<string, string>
  editing: boolean
  error: string
  busy: boolean
}

export type SwitcherTab = { key: string; title: string; active: boolean }
export type SwitcherState = { tabs: SwitcherTab[]; index: number }

const SUPPORTED_TYPES = new Set(["string", "number", "integer", "boolean", "multiselect"])

export function answerableFields(form: FormInfo): FormField[] {
  return (form.fields ?? []).filter((field) => {
    if (!field || field.hidden) return false
    if (field.type === "external") return false
    if (!SUPPORTED_TYPES.has(field.type)) return false
    return true
  })
}

function hasOptions(field: FormField) {
  return (field.options?.length ?? 0) > 0 || (field.type === "boolean" && !(field.options?.length ?? 0))
}

export function rowsFor(field: FormField, _state: AnswerState): Row[] {
  const options = field.options ?? []
  if (field.type === "boolean" && options.length === 0) {
    return [
      { kind: "option", value: true, label: "Yes" },
      { kind: "option", value: false, label: "No" },
    ]
  }
  if (options.length > 0) {
    const rows: Row[] = options.map((option) => ({
      kind: "option",
      value: option.value,
      label: option.label,
      description: option.description,
    }))
    if (field.custom) rows.push({ kind: "custom", label: "Type your own answer…" })
    return rows
  }
  return [
    {
      kind: "custom",
      label:
        field.type === "number" || field.type === "integer" ? "Enter a number…" : "Type your answer…",
    },
  ]
}

export function isRowChecked(row: Row, field: FormField, state: AnswerState): boolean {
  const key = field.key
  if (row.kind === "custom") {
    if (hasOptions(field)) return !!state.customChoice[key]
    return true
  }
  if (field.type === "multiselect") {
    const current = state.values[key]
    return Array.isArray(current) && current.includes(String(row.value))
  }
  if (state.customChoice[key]) return false
  return state.values[key] === row.value
}

export function initialRowIndex(field: FormField | undefined, state: AnswerState): number {
  if (!field) return 0
  const rows = rowsFor(field, state)
  const index = rows.findIndex((row) => isRowChecked(row, field, state))
  return index >= 0 ? index : 0
}

export function initAnswerState(form: FormInfo): AnswerState {
  const fields = answerableFields(form)
  const values: Record<string, AnswerValue | undefined> = {}
  const customChoice: Record<string, boolean> = {}
  const customText: Record<string, string> = {}

  for (const field of fields) {
    const key = field.key
    customText[key] = ""
    if (field.type === "boolean" && !(field.options?.length ?? 0)) {
      if (typeof field.default === "boolean") values[key] = field.default
      continue
    }
    if (field.type === "multiselect") {
      values[key] = Array.isArray(field.default) ? [...field.default] : []
      continue
    }
    if ((field.options?.length ?? 0) > 0) {
      if (typeof field.default === "string" && field.options!.some((option) => option.value === field.default)) {
        values[key] = field.default
      } else if (typeof field.default === "string" && field.default) {
        customChoice[key] = true
        customText[key] = field.default
      }
      continue
    }
    if (field.default !== undefined) {
      customText[key] = Array.isArray(field.default) ? field.default.join(", ") : String(field.default)
    }
  }

  const state: AnswerState = {
    form,
    fields,
    fieldIndex: 0,
    rowIndex: 0,
    values,
    customChoice,
    customText,
    editing: false,
    error: "",
    busy: false,
  }
  state.rowIndex = initialRowIndex(fields[0], state)
  return state
}

export function moveRow(state: AnswerState, delta: number): AnswerState {
  const field = state.fields[state.fieldIndex]
  if (!field) return state
  const rows = rowsFor(field, state)
  if (rows.length < 2) return state
  const rowIndex = (state.rowIndex + delta + rows.length) % rows.length
  return { ...state, rowIndex, editing: false, error: "" }
}

export function moveField(state: AnswerState, delta: number): AnswerState {
  if (state.fields.length < 2) return state
  const fieldIndex = (state.fieldIndex + delta + state.fields.length) % state.fields.length
  const next: AnswerState = { ...state, fieldIndex, editing: false, error: "" }
  next.rowIndex = initialRowIndex(state.fields[fieldIndex], next)
  return next
}

export function applySelect(state: AnswerState): AnswerState {
  const field = state.fields[state.fieldIndex]
  if (!field) return state
  const rows = rowsFor(field, state)
  const row = rows[state.rowIndex] ?? rows[0]
  if (!row) return state

  if (row.kind === "custom") {
    return {
      ...state,
      editing: true,
      customChoice: field.options?.length ? { ...state.customChoice, [field.key]: true } : state.customChoice,
      error: "",
    }
  }

  const key = field.key
  if (field.type === "multiselect") {
    const current = Array.isArray(state.values[key]) ? [...(state.values[key] as string[])] : []
    const value = String(row.value)
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    return {
      ...state,
      values: { ...state.values, [key]: next },
      editing: false,
      error: "",
    }
  }

  let next: AnswerState = {
    ...state,
    values: { ...state.values, [key]: row.value },
    customChoice: { ...state.customChoice, [key]: false },
    editing: false,
    error: "",
  }

  if (next.fieldIndex < next.fields.length - 1) {
    next = { ...next, fieldIndex: next.fieldIndex + 1, rowIndex: 0 }
    next.rowIndex = initialRowIndex(next.fields[next.fieldIndex], next)
  }
  return next
}

export function selectRow(state: AnswerState, rowIndex: number): AnswerState {
  const withRow = { ...state, rowIndex }
  const field = state.fields[state.fieldIndex]
  if (!field) return withRow
  const row = rowsFor(field, state)[rowIndex]
  if (!row) return withRow
  if (row.kind === "custom") {
    return {
      ...withRow,
      editing: true,
      customChoice: field.options?.length ? { ...state.customChoice, [field.key]: true } : state.customChoice,
      error: "",
    }
  }
  return applySelect(withRow)
}

export function setCustomText(state: AnswerState, text: string): AnswerState {
  const field = state.fields[state.fieldIndex]
  if (!field) return state
  const withOptions = (field.options?.length ?? 0) > 0
  return {
    ...state,
    customText: { ...state.customText, [field.key]: text },
    customChoice: withOptions ? { ...state.customChoice, [field.key]: true } : state.customChoice,
    editing: true,
    error: "",
  }
}

export function setCustomEditing(state: AnswerState): AnswerState {
  const field = state.fields[state.fieldIndex]
  if (!field) return state
  const withOptions = (field.options?.length ?? 0) > 0
  return {
    ...state,
    editing: true,
    customChoice: withOptions ? { ...state.customChoice, [field.key]: true } : state.customChoice,
    error: "",
  }
}

export function effectiveValue(field: FormField, state: AnswerState): AnswerValue | undefined {
  const key = field.key
  if (field.type === "boolean" && !(field.options?.length ?? 0)) {
    return typeof state.values[key] === "boolean" ? (state.values[key] as boolean) : undefined
  }
  if (field.type === "multiselect") {
    const base = Array.isArray(state.values[key]) ? [...(state.values[key] as string[])] : []
    if (field.custom && state.customChoice[key]) {
      const extra = (state.customText[key] ?? "").trim()
      if (extra) base.push(extra)
    }
    return base
  }
  if ((field.options?.length ?? 0) > 0) {
    if (state.customChoice[key]) {
      const text = (state.customText[key] ?? "").trim()
      return text ? text : undefined
    }
    return state.values[key]
  }
  const text = (state.customText[key] ?? "").trim()
  if (!text) return undefined
  if (field.type === "number" || field.type === "integer") {
    const number = Number(text)
    if (!Number.isFinite(number)) return undefined
    return field.type === "integer" ? Math.trunc(number) : number
  }
  return text
}

export function buildAnswer(state: AnswerState): { answer?: Record<string, AnswerValue>; error?: string } {
  const answer: Record<string, AnswerValue> = {}

  for (const field of state.fields) {
    const label = field.title || field.key

    if (field.type === "multiselect") {
      const base = Array.isArray(state.values[field.key]) ? [...(state.values[field.key] as string[])] : []
      if (base.length > 0 || (field.custom && state.customChoice[field.key] && (state.customText[field.key] ?? "").trim())) {
        answer[field.key] = effectiveValue(field, state) as string[]
      }
      if (field.required && (!Array.isArray(answer[field.key]) || (answer[field.key] as string[]).length === 0)) {
        return { error: `Please answer: ${label}` }
      }
      continue
    }

    if (field.type === "boolean" && !(field.options?.length ?? 0)) {
      if (typeof state.values[field.key] === "boolean") answer[field.key] = state.values[field.key] as boolean
      else if (field.required) return { error: `Please answer: ${label}` }
      continue
    }

    if ((field.options?.length ?? 0) === 0) {
      const text = (state.customText[field.key] ?? "").trim()
      if (!text) {
        if (field.required) return { error: `Please answer: ${label}` }
        continue
      }
      if (field.type === "number" || field.type === "integer") {
        const number = Number(text)
        if (!Number.isFinite(number)) return { error: `Enter a number for: ${label}` }
        answer[field.key] = field.type === "integer" ? Math.trunc(number) : number
      } else {
        answer[field.key] = text
      }
      continue
    }

    const value = effectiveValue(field, state)
    if (value === undefined || (typeof value === "string" && value.trim() === "")) {
      if (field.required) return { error: `Please answer: ${label}` }
      continue
    }
    answer[field.key] = value
  }

  if (state.fields.length > 0 && Object.keys(answer).length === 0) {
    return { error: "Select or type at least one answer before submitting." }
  }
  return { answer }
}
