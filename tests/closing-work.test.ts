import assert from "node:assert/strict";
import test from "node:test";
import { closingWorkDone, finishBeforeClosing } from "../src/lib/auto-download/closing-work.ts";
import { flushPromises } from "./helpers/hook-harness.ts";

test("closing waits for the work that is still running, also when it fails", async () => {
  await closingWorkDone();
  let first = () => {};
  let second = (_error: Error) => {};
  let done = false;
  finishBeforeClosing(new Promise<void>((resolve) => (first = resolve)));
  void closingWorkDone().then(() => (done = true));
  finishBeforeClosing(new Promise((_resolve, reject) => (second = reject)));
  first();
  await flushPromises();
  assert.equal(done, false, "work that was added while waiting counts too");
  second(new Error("fixture"));
  await flushPromises();
  assert.equal(done, true);
});
