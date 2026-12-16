import { test } from "node:test"
import assert from "node:assert/strict"
import { BindingEngine, resolveBinding } from "../src/main/engine.ts"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test("normal mode maps the face buttons", () => {
  assert.deepEqual(resolveBinding("normal", "a"), { action: "answer.open" })
  assert.deepEqual(resolveBinding("normal", "x"), { action: "dictate.toggle" })
  assert.equal(resolveBinding("dictating", "dpad-up"), undefined)
})

test("tap on a hold binding fires the tap action", () => {
  const out: string[] = []
  const engine = new BindingEngine({ mode: () => "normal", emit: (a) => out.push(a) })
  engine.handle({ control: "menu", pressed: true })
  engine.handle({ control: "menu", pressed: false })
  assert.deepEqual(out, ["help.toggle"])
})

test("holding B interrupts once", async () => {
  const out: string[] = []
  const engine = new BindingEngine({ mode: () => "normal", emit: (a) => out.push(a) })
  engine.handle({ control: "b", pressed: true })
  await sleep(650)
  engine.handle({ control: "b", pressed: false })
  assert.deepEqual(out, ["session.interrupt"])
})

test("releaseAll stops repeats", async () => {
  const out: string[] = []
  const engine = new BindingEngine({ mode: () => "normal", emit: (a) => out.push(a) })
  engine.handle({ control: "dpad-down", pressed: true })
  await sleep(500)
  engine.releaseAll()
  const count = out.length
  await sleep(200)
  assert.ok(count > 1, "held D-pad repeats")
  assert.equal(out.length, count)
})
