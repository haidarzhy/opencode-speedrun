import { test } from "node:test"
import assert from "node:assert/strict"
import { diffPad, releaseAll } from "../src/window/gamepad.ts"
import type { Control } from "../src/contract.ts"

const pad = (pressed: number[], values: Record<number, number> = {}) => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: values[i] ?? (pressed.includes(i) ? 1 : 0) })),
})

test("standard mapping buttons produce press and release edges once", () => {
  const held = new Set<Control>()
  assert.deepEqual(diffPad(pad([0, 12]), held), [
    { control: "a", pressed: true },
    { control: "dpad-up", pressed: true },
  ])
  assert.deepEqual(diffPad(pad([0, 12]), held), [])
  assert.deepEqual(diffPad(pad([12]), held), [{ control: "a", pressed: false }])
})

test("view and menu map to buttons 8 and 9, guide is ignored", () => {
  const held = new Set<Control>()
  assert.deepEqual(
    diffPad(pad([8, 9, 16]), held).map((e) => e.control),
    ["view", "menu"],
  )
})

test("triggers use hysteresis", () => {
  const held = new Set<Control>()
  assert.deepEqual(diffPad(pad([], { 7: 0.4 }), held), [])
  assert.deepEqual(diffPad(pad([], { 7: 0.6 }), held), [{ control: "rt", pressed: true }])
  assert.deepEqual(diffPad(pad([], { 7: 0.35 }), held), [])
  assert.deepEqual(diffPad(pad([], { 7: 0.2 }), held), [{ control: "rt", pressed: false }])
})

test("releaseAll releases every held control", () => {
  const held = new Set<Control>()
  diffPad(pad([1, 4]), held)
  assert.deepEqual(releaseAll(held), [
    { control: "b", pressed: false },
    { control: "lb", pressed: false },
  ])
  assert.equal(held.size, 0)
})
