const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const Module = require("node:module");

function compile(path, mocks = {}) {
  const mod = new Module(path);
  mod.require = (name) => {
    if (name in mocks) return mocks[name];
    throw Error(name);
  };
  mod._compile(
    ts.transpileModule(fs.readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    path,
  );
  return mod.exports;
}

function memoryAdapter() {
  const saved = new Map();
  return {
    saved,
    async getItem(key) { return saved.get(key) ?? null; },
    async setItem(key, value) { saved.set(key, value); },
    async removeItem(key) { saved.delete(key); },
  };
}

const adapter = memoryAdapter();
const cooking = compile("src/lib/cookingSession.ts", {
  "./authStorage": { authStorageAdapter: adapter },
});

const steps = ["Add onions", "Simmer for 2 minutes", "Serve"];
const scope = (userId = "user-A", householdId = "house-A", recipeId = "recipe-A") =>
  ({ userId, householdId, recipeId });

test("timed cooking steps detect seconds, minutes, and hours", () => {
  assert.equal(cooking.suggestedTimerSeconds("Rest for 30 seconds"), 30);
  assert.equal(cooking.suggestedTimerSeconds("Simmer for 6 minutes per side"), 360);
  assert.equal(cooking.suggestedTimerSeconds("Slow cook for 1.5 hours"), 5400);
  assert.equal(cooking.suggestedTimerSeconds("Season to taste"), null);
});

test("cooking session restores from storage after a process restart", async () => {
  const disk = memoryAdapter();
  const instance1 = cooking.createCookingSessionStore(disk);
  await instance1.saveStep(scope(), 2, steps);
  const instance2 = cooking.createCookingSessionStore(disk);
  assert.equal((await instance2.read(scope(), steps)).stepIndex, 2);
  await instance2.clear(scope());
  assert.deepEqual(await instance1.read(scope(), steps), { stepIndex: 0, timer: null });
});

test("timers retain their absolute deadline across a restart and never reset elapsed time", async () => {
  const disk = memoryAdapter();
  const start = cooking.createCookingSessionStore(disk);
  const timer = await start.startTimer(scope(), 1, 90, steps, 1000);
  assert.equal(timer.endsAt, 91000);
  assert.equal(cooking.remainingTimerSeconds(timer, 31000), 60);

  const restarted = cooking.createCookingSessionStore(disk);
  const resumed = await restarted.read(scope(), steps);
  assert.equal(resumed.timer.endsAt, 91000);
  assert.equal(cooking.remainingTimerSeconds(resumed.timer, 92000), 0);
  assert.equal(cooking.remainingTimerSeconds(resumed.timer, 150000), 0);
  assert.equal(cooking.formatCookingTimer(90), "1:30");
  assert.equal(cooking.formatCookingTimer(3661), "1:01:01");
  await restarted.cancelTimer(scope(), steps);
  assert.equal((await cooking.createCookingSessionStore(disk).read(scope(), steps)).timer, null);
});

test("different accounts, households and recipes cannot read each other's sessions", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  await store.saveStep(scope(), 2, steps);
  await store.startTimer(scope(), 1, 60, steps, 1000);

  for (const other of [
    scope("user-B", "house-A", "recipe-A"),
    scope("user-A", "house-B", "recipe-A"),
    scope("user-A", "house-A", "recipe-B"),
  ]) {
    assert.deepEqual(await cooking.createCookingSessionStore(disk).read(other, steps),
      { stepIndex: 0, timer: null });
  }
  assert.equal((await store.read(scope(), steps)).stepIndex, 2);
});

test("edited instructions invalidate the old step and timer and drop stale records", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  await store.saveStep(scope(), 2, steps);
  await store.startTimer(scope(), 1, 50, steps, 1000);
  const modified = ["Preheat oven", "Serve"];
  assert.deepEqual(await cooking.createCookingSessionStore(disk).read(scope(), modified),
    { stepIndex: 0, timer: null });
  assert.deepEqual(await store.read(scope(), steps),
    { stepIndex: 0, timer: null });
});

test("corrupt and unsupported records are discarded without crashing", async () => {
  for (const invalid of [
    "{not-json",
    "null",
    JSON.stringify({ version: 999, recipeFingerprint: JSON.stringify(steps), stepIndex: 1, timer: null }),
    JSON.stringify({ version: 1, recipeFingerprint: JSON.stringify(steps), stepIndex: NaN, timer: null }),
    JSON.stringify({ version: 1, recipeFingerprint: JSON.stringify(steps), stepIndex: 1,
      timer: { stepIndex: 1, durationSeconds: 15, endsAt: "invalid" } }),
  ]) {
    const disk = memoryAdapter();
    await disk.setItem("mealventory.cooking.v1.user-A.house-A.recipe-A", invalid);
    const store = cooking.createCookingSessionStore(disk);
    assert.deepEqual(await store.read(scope(), steps), { stepIndex: 0, timer: null });
    assert.equal(disk.saved.size, 0);
  }
});

test("cancelled timers and completed meals clear the correct persisted session", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  const other = scope("user-B");
  await store.startTimer(scope(), 1, 120, steps, 1000);
  await store.saveStep(other, 1, steps);
  await store.cancelTimer(scope(), steps);
  assert.equal((await store.read(scope(), steps)).timer, null);
  assert.equal((await store.read(other, steps)).stepIndex, 1);
  await store.clear(scope());
  assert.deepEqual(await cooking.createCookingSessionStore(disk).read(scope(), steps),
    { stepIndex: 0, timer: null });
  assert.equal((await store.read(other, steps)).stepIndex, 1);
});

test("sign-out clears every indexed recipe for the user but leaves other users intact", async () => {
  const disk = memoryAdapter();
  const instance = cooking.createCookingSessionStore(disk);
  await instance.saveStep(scope(), 1, steps);
  await instance.saveStep(scope("user-A", "house-B", "recipe-B"), 2, steps);
  await instance.saveStep(scope("user-B", "house-A", "recipe-A"), 2, steps);
  await instance.clearUser("user-A");
  const restored = cooking.createCookingSessionStore(disk);
  assert.equal((await restored.read(scope(), steps)).stepIndex, 0);
  assert.equal((await restored.read(scope("user-A", "house-B", "recipe-B"), steps)).stepIndex, 0);
  assert.equal((await restored.read(scope("user-B"), steps)).stepIndex, 2);
});

test("overlapping step writes serialize and the newest step survives restart", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  await Promise.all([
    store.saveStep(scope(), 1, steps),
    store.saveStep(scope(), 2, steps),
  ]);
  assert.equal((await cooking.createCookingSessionStore(disk).read(scope(), steps)).stepIndex, 2);
});

test("invalid identity and timer inputs are rejected without persisting a record", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  assert.throws(() => store.read(scope("", "house-A", "recipe-A"), steps));
  await assert.rejects(store.startTimer(scope(), 1, NaN, steps, 0));
  await assert.rejects(store.startTimer(scope(), 1, 30, steps, NaN));
  assert.equal(disk.saved.size, 0);
});

test("encoded user, household and recipe delimiters cannot collide", async () => {
  const disk = memoryAdapter();
  const store = cooking.createCookingSessionStore(disk);
  const first = scope("a.b", "c", "recipe");
  const second = scope("a", "b.c", "recipe");
  await store.saveStep(first, 1, steps);
  await store.saveStep(second, 2, steps);
  const restarted = cooking.createCookingSessionStore(disk);
  assert.equal((await restarted.read(first, steps)).stepIndex, 1);
  assert.equal((await restarted.read(second, steps)).stepIndex, 2);
  await restarted.clearUser("a.b");
  assert.equal((await restarted.read(first, steps)).stepIndex, 0);
  assert.equal((await restarted.read(second, steps)).stepIndex, 2);
});
