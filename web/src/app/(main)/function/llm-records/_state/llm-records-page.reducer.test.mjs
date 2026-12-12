import { canDeleteTaskRecords, initialLLMRecordsPageState, llmRecordsPageReducer } from "./llm-records-page.reducer.ts";
import assert from "node:assert/strict";
import test from "node:test";

const reduce = (actions, state = initialLLMRecordsPageState) => actions.reduce(llmRecordsPageReducer, state);
const pick = (task) => ({ type: "taskFilterChanged", task });
const success = (state, items, total = items.length) => ({
  type: "recordsLoaded",
  requestId: state.list.requestId,
  items,
  total,
});
const failure = (state) => ({ type: "recordsFailed", requestId: state.list.requestId });
const row = { id: 1, task_id: "A" };

test("a failed task change keeps old rows and destructive actions out of the new view", () => {
  const first = reduce([pick("A")]);
  const ready = reduce([success(first, [row])], first);
  assert.equal(canDeleteTaskRecords(ready), true);
  const second = reduce([{ type: "deleteDialogOpenChanged", open: true }, pick("B")], ready);
  assert.equal(second.deleteDialogOpen, false);
  assert.equal(second.list.status, "loading");
  assert.equal(canDeleteTaskRecords(second), false);
  assert.deepEqual(second.list.items, []);
  assert.equal(second.list.total, 0);
  const failed = reduce([failure(second)], second);
  assert.equal(failed.list.status, "failed");
  assert.equal(canDeleteTaskRecords(failed), false);
  assert.equal(reduce([success(first, [row])], failed), failed);
  const retry = reduce([{ type: "recordsRetried" }], failed);
  assert.equal(retry.list.status, "loading");
  assert.equal(reduce([failure(second)], retry), retry);
  const recovered = reduce([success(retry, [{ id: 2, task_id: "B" }])], retry);
  assert.equal(canDeleteTaskRecords(recovered), true);
  assert.equal(reduce([failure(first), success(first, [row])], recovered), recovered);
});

test("A → B → A and changing pages each invalidate an outstanding response", () => {
  const first = reduce([pick("A")]);
  const latest = reduce([pick("B"), pick("A")], first);
  assert.equal(reduce([success(first, [row]), failure(first)], latest), latest);
  const page = reduce([success(latest, [row], 51), { type: "pagination/pageChanged", page: 1 }], latest);
  assert.equal(canDeleteTaskRecords(page), false);
  assert.deepEqual(page.list.items, []);
  assert.equal(reduce([success(latest, [row]), failure(latest)], page), page);
  const adjusted = reduce([success(page, [], 50)], page);
  assert.equal(adjusted.pagination.page, 0);
  assert.equal(adjusted.list.status, "loading");
  assert.notEqual(adjusted.list.requestId, page.list.requestId);
});

test("deletion requires current, non-empty results belonging to the selected task", () => {
  const first = reduce([pick("A")]);
  for (const items of [[], [row, { id: 2, task_id: "B" }]]) {
    assert.equal(canDeleteTaskRecords(reduce([success(first, items)], first)), false);
  }
  const ready = reduce([success(first, [row])], first);
  for (const action of [
    { type: "sessionChanged", session: "pending" },
    { type: "modelFilterChanged", model: "changed" },
    { type: "pagination/sizeChanged", size: 25 },
    { type: "request/started", key: "deleteTask" },
    { type: "taskRecordsDeleted" },
  ]) {
    assert.equal(canDeleteTaskRecords(reduce([action], ready)), false, action.type);
  }
});

test("debounced session trims and resets to the first page", () => {
  const s = reduce([
    { type: "pagination/pageChanged", page: 3 },
    { type: "sessionChanged", session: "  abc " },
    { type: "sessionDebounced" },
  ]);
  assert.equal(s.filters.debouncedSession, "abc");
  assert.equal(s.pagination.page, 0);
});

test("recording toggle is optimistic, takes the server value, and reverts on failure", () => {
  const loaded = reduce([{ type: "recordingLoaded", enabled: false }]);
  assert.deepEqual(loaded.recording, { enabled: false, known: true, busy: false });
  const started = llmRecordsPageReducer(loaded, { type: "recordingToggleStarted", on: true });
  assert.deepEqual(started.recording, { enabled: true, known: true, busy: true });
  const failed = reduce([{ type: "recordingSaveFailed", on: true }, { type: "recordingToggleFinished" }], started);
  assert.deepEqual(failed.recording, { enabled: false, known: true, busy: false });
  const saved = reduce([{ type: "recordingSaved", enabled: false }], started);
  assert.equal(saved.recording.enabled, false);
});

test("detail load clears old data; clearing keeps the loading flag", () => {
  const rec = { id: 1 };
  const s = reduce([
    { type: "recordSelected", record: rec },
    { type: "detailLoadStarted" },
    { type: "detailLoaded", detail: { id: 1 } },
    { type: "detailLoadFinished" },
  ]);
  assert.deepEqual(s.detail.data, { id: 1 });
  const next = llmRecordsPageReducer(s, { type: "detailLoadStarted" });
  assert.deepEqual([next.detail.data, next.detail.loading], [null, true]);
  const cleared = reduce([{ type: "recordSelected", record: null }, { type: "detailCleared" }], next);
  assert.deepEqual([cleared.detail.selected, cleared.detail.data, cleared.detail.loading], [null, null, true]);
});

test("deleting a task's records resets the view and bumps the reload tick", () => {
  const s = reduce([
    { type: "taskFilterChanged", task: "7" },
    { type: "pagination/pageChanged", page: 2 },
    { type: "recordSelected", record: { id: 1 } },
    { type: "detailLoaded", detail: { id: 1 } },
    { type: "deleteDialogOpenChanged", open: true },
    { type: "request/started", key: "deleteTask" },
    { type: "taskRecordsDeleted" },
    { type: "request/finished", key: "deleteTask" },
  ]);
  assert.equal(s.filters.task, "");
  assert.equal(s.pagination.page, 0);
  assert.equal(s.reloadTick, 1);
  assert.deepEqual([s.detail.selected, s.detail.data], [null, null]);
  assert.equal(s.deleteDialogOpen, false);
  assert.deepEqual(s.requests.deleteTask, { pending: false, error: "" });
});
