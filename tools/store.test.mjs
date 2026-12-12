import assert from "node:assert/strict";
import test from "node:test";

// Exercise the real store without waiting for Zen's session writes or touching a profile.
const entry = (id, wakeAt = null) => ({ id, wakeAt, url: "https://example.org", state: {} });
let instance = 0;

async function fixture(t, data = { entries: [] }) {
  const disk = { data, writes: 0, fail: false };
  const changes = [];
  const timers = [];
  const win = {
    document: { querySelectorAll: () => [] },
    SessionStore: { getCustomTabValue: tab => tab.id },
  };
  t.mock.method(console, "error", () => {});
  Object.assign(globalThis, {
    ChromeUtils: {
      defineESModuleGetters(lazy) {
        lazy.BrowserWindowTracker = { orderedWindows: [win], getTopWindow: () => win };
        lazy.PrivateBrowsingUtils = { isWindowPrivate: () => false };
      },
    },
    Services: { obs: { addObserver() {}, notifyObservers: () => changes.push(disk.data) } },
    L10nRegistry: { getInstance: () => ({ hasSource: () => true }) },
    PathUtils: { profileDir: "", join: () => "test.json" },
    Ci: { nsITimer: { TYPE_ONE_SHOT: 0, TYPE_REPEATING_SLACK: 1 } },
    Cc: {
      "@mozilla.org/timer;1": {
        createInstance: () => ({
          cancel() {},
          initWithCallback: (_, delay, type) => timers.push({ delay, type }),
        }),
      },
    },
    IOUtils: {
      async readJSON() {
        return structuredClone(disk.data);
      },
      async writeJSON(_, value) {
        if (disk.fail) {
          throw new Error("disk full");
        }
        disk.data = structuredClone(value);
        disk.writes++;
      },
    },
  });
  const { TabSnooze: store } = await import(
    `../src/resources/zen-tab-snooze/TabSnooze.sys.mjs?test=${++instance}`
  );
  return { store, disk, changes, timers, win };
}

test("failed edits do not publish changes or leak into the next successful write", async t => {
  const { store, disk, changes } = await fixture(t, { entries: [entry("a")] });
  disk.fail = true;
  await assert.rejects(store.add([entry("b")]), /disk full/);
  await assert.rejects(store.reschedule(["a"], 123), /disk full/);
  await assert.rejects(store.remove(["a"]), /disk full/);
  assert.deepEqual(store.entries, [entry("a")]);
  assert.equal(changes.length, 0);
  disk.fail = false;
  await store.add([entry("c", 100)]);
  assert.deepEqual(disk.data.entries, [entry("c", 100), entry("a")]);
  assert.deepEqual(changes, [disk.data]);
});

test("invalid or newer data is not overwritten, reading can recover", async t => {
  const { store, disk } = await fixture(t, { version: 999, entries: [] });
  await assert.rejects(store.add([entry("new")]));
  disk.data = { entries: [entry("saved"), entry("bad", 1e20)] };
  await assert.rejects(store.add([entry("new")]));
  assert.equal(disk.writes, 0);
  disk.data = { entries: [entry("saved")] };
  await store.add([entry("new")]);
  assert.deepEqual(disk.data.entries, [entry("saved"), entry("new")]);
});

test("concurrent wake, remove and reschedule cannot act twice on one entry", async t => {
  const { store, disk, win } = await fixture(t, { entries: [entry("a")] });
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  store.registerWindow(win, async entries => {
    started.resolve();
    await gate.promise;
    return entries;
  });
  store.startupDone();
  const wake = store.wake(["a"]);
  await started.promise;
  const remove = store.remove(["a"]);
  const edit = store.reschedule(["a"], 500);
  gate.resolve();
  assert.deepEqual(await wake, [entry("a")]);
  assert.deepEqual(await remove, []);
  assert.equal(await edit, 0);
  assert.deepEqual(disk.data.waking[0].entry, entry("a"));
  assert.equal(disk.writes, 1);
});

test("early session writes cannot discard an interrupted wake on startup", async t => {
  const waking = ["restored", "lost"].map(id => ({ entry: entry(id, 1), wokenAt: 1 }));
  const { store, win, disk } = await fixture(t, { entries: [], waking });
  win.document.querySelectorAll = () => [{ id: "restored" }];
  await store.load();
  store.observe(null, "sessionstore-state-write-complete");
  const opened = [];
  store.registerWindow(win, entries => {
    opened.push(...entries);
    return entries;
  });
  store.startupDone();
  await store.checkDue();
  assert.deepEqual(opened, [entry("lost", 1)]);
  assert.equal(disk.data.waking.length, 1);
});

test("a failed save after opening a tab is retried without reopening the tab", async t => {
  const { store, win, disk } = await fixture(t, { entries: [entry("a", 1)] });
  const opened = [];
  disk.fail = true;
  store.registerWindow(win, entries => {
    opened.push(...entries);
    return entries;
  });
  store.startupDone();
  await store.checkDue();
  disk.fail = false;
  await store.checkDue();
  assert.equal(opened.length, 1);
  assert.equal(store.entries.length, 0);
  assert.equal(disk.data.waking[0].entry.id, "a");
});

test("failed restores back off, long delays stay within the timer limit", async t => {
  const { store, win, timers } = await fixture(t, { entries: [entry("a", 1)] });
  let tries = 0;
  store.registerWindow(win, () => {
    tries++;
    return [];
  });
  store.startupDone();
  await store.checkDue();
  assert.equal(tries, 1);
  assert.ok(timers.at(-1).delay > 50000);
  await store.reschedule(["a"], Date.now() + 1e11);
  assert.equal(timers.at(-1).delay, 2 ** 31 - 1);
});
