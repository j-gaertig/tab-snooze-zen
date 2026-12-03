/* Zen Tab Snooze: the snoozed tabs and the timer that wakes them.
 *
 * One instance is shared by every browser window. Windows register a waker
 * with registerWindow(); when a snooze is up, the most recently used
 * normal window brings the tab back. Snoozed tabs are kept in
 * <profile>/zen-tab-snooze.json so they survive restarts.
 *
 * A woken tab stays in the file (under "waking") until the session store has
 * written the restored tab to disk, so a crash in between can't lose it. On
 * the next start it is dropped if the tab is there, and woken again if not.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

const FILE_NAME = "zen-tab-snooze.json";
const FILE_VERSION = 2;
// Marks a restored tab, so a crash right after waking can be sorted out.
const TAB_VALUE = "zenTabSnoozeId";
// A session store write this long after a wake surely contains the tab.
const PERSIST_GRACE_MS = 2000;
// How long to wait before trying again to bring back a tab that failed.
const RETRY_MS = 60 * 1000;
const CHANGED_TOPIC = "zen-tab-snooze-changed";
// Timers can be late after the computer slept; check now and then anyway.
const SAFETY_CHECK_MS = 60 * 1000;
const L10N_SOURCE = "zen-tab-snooze";
const L10N_LOCALES = ["en-US", "de"];
const RESOURCE_URL = "chrome://userchrome/content/zen-tab-snooze/";

// Snoozed "indefinitely" means wakeAt is null: those only come back by hand.
const byWakeAt = (a, b) =>
  (a.wakeAt ?? Infinity) - (b.wakeAt ?? Infinity) || a.snoozedAt - b.snoozedAt;

class TabSnoozeStore {
  /** @type {object[]} Sorted by wakeAt, indefinite ones last */
  entries = [];
  #path = PathUtils.join(PathUtils.profileDir, FILE_NAME);
  #loaded = null;
  #saving = Promise.resolve();
  #timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  #safetyTimer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  #wakers = new Map();
  #queue = Promise.resolve();
  #startupDone = false;
  /** @type {{entry: object, wokenAt: number}[]} Woken, not yet in the session file */
  #waking = [];
  /** @type {Map<string, number>} Entry id -> when to try waking it again */
  #retryAt = new Map();

  constructor() {
    this.#registerL10n();
    Services.obs.addObserver(this, "wake_notification");
    Services.obs.addObserver(this, "quit-application-granted");
    Services.obs.addObserver(this, "sessionstore-state-write-complete");
    this.#safetyTimer.initWithCallback(
      () => this.checkDue(),
      SAFETY_CHECK_MS,
      Ci.nsITimer.TYPE_REPEATING_SLACK
    );
  }

  /** Where the mod's files are, as a chrome:// URL ending in a slash. */
  get resourceURL() {
    return RESOURCE_URL;
  }

  /** Observer topic sent whenever the list of snoozed tabs changes. */
  get changedTopic() {
    return CHANGED_TOPIC;
  }

  /** SessionStore custom tab value that marks a woken tab with its entry id. */
  get tabValueKey() {
    return TAB_VALUE;
  }

  // Strings live next to this file, in locales/<locale>/zen-tab-snooze.ftl.
  #registerL10n() {
    try {
      const registry = L10nRegistry.getInstance();
      if (registry.hasSource(L10N_SOURCE)) {
        return;
      }
      registry.registerSources([
        new L10nFileSource(L10N_SOURCE, "app", L10N_LOCALES, `${RESOURCE_URL}locales/{locale}/`),
      ]);
    } catch (e) {
      console.error("Zen Tab Snooze: could not register strings", e);
    }
  }

  /** Reads the file once; later calls return the same promise. */
  load() {
    this.#loaded ??= (async () => {
      try {
        const data = await IOUtils.readJSON(this.#path);
        const valid = entry =>
          entry &&
          typeof entry === "object" &&
          typeof entry.id === "string" &&
          entry.id.length > 0 &&
          typeof entry.url === "string" &&
          (entry.title === undefined || typeof entry.title === "string") &&
          (entry.icon === undefined || typeof entry.icon === "string") &&
          entry.state &&
          typeof entry.state === "object" &&
          !Array.isArray(entry.state) &&
          (entry.wakeAt === null ||
            (typeof entry.wakeAt === "number" && Number.isFinite(entry.wakeAt)));
        this.entries = (Array.isArray(data?.entries) ? data.entries : [])
          .filter(valid)
          .sort(byWakeAt);
        this.#waking = (Array.isArray(data?.waking) ? data.waking : []).filter(item =>
          valid(item?.entry)
        );
      } catch (e) {
        if (e.name !== "NotFoundError") {
          console.error("Zen Tab Snooze: could not read", this.#path, e);
        }
      }
      this.#schedule();
    })();
    return this.#loaded;
  }

  /** Writes the file. Rejects if that fails, so callers can keep tabs open. */
  #save() {
    const data = { version: FILE_VERSION, entries: this.entries, waking: this.#waking };
    const write = this.#saving.then(() =>
      IOUtils.writeJSON(this.#path, data, { tmpPath: `${this.#path}.tmp` })
    );
    this.#saving = write.catch(e => console.error("Zen Tab Snooze: could not save", e));
    return write;
  }

  /** After every change: keep the order, re-arm the timer, tell the windows, save. */
  #changed() {
    this.entries.sort(byWakeAt);
    this.#schedule();
    Services.obs.notifyObservers(null, CHANGED_TOPIC);
    return this.#save();
  }

  /** @returns {object|null} The snoozed tab with this id */
  get(id) {
    return this.entries.find(entry => entry.id === id) ?? null;
  }

  /** Saves new snoozes. Throws, and keeps nothing, if they can't be written. */
  async add(entries) {
    await this.load();
    this.entries.push(...entries);
    try {
      await this.#changed();
    } catch (e) {
      const added = new Set(entries);
      this.entries = this.entries.filter(entry => !added.has(entry));
      this.#changed().catch(() => {});
      throw e;
    }
  }

  /** @returns {object[]} The entries that were taken out */
  async remove(ids) {
    await this.load();
    const set = new Set(ids);
    const removed = this.entries.filter(entry => set.has(entry.id));
    if (removed.length) {
      this.entries = this.entries.filter(entry => !set.has(entry.id));
      await this.#changed().catch(() => {});
    }
    return removed;
  }

  /** Gives snoozed tabs a new wake time (null for indefinitely). */
  async reschedule(ids, wakeAt) {
    await this.load();
    const set = new Set(ids);
    for (const entry of this.entries) {
      if (set.has(entry.id)) {
        entry.wakeAt = wakeAt;
        this.#retryAt.delete(entry.id);
      }
    }
    return this.#changed().catch(() => {});
  }

  // Waking

  /**
   * @param {Window} window - A browser window
   * @param {function(object[], object): Promise<void>} wake - Brings entries back
   */
  registerWindow(window, wake) {
    this.#wakers.set(window, wake);
    this.checkDue();
  }

  /** Called when a window closes. */
  unregisterWindow(window) {
    this.#wakers.delete(window);
  }

  /**
   * Lets the first window hold the startup catch-up until every window is
   * restored, then sorts out tabs that were being woken when Zen last quit.
   */
  startupDone() {
    if (this.#startupDone) {
      return;
    }
    this.#startupDone = true;
    this.#enqueue(() => this.#reconcileWaking()).then(() => this.checkDue());
  }

  async #reconcileWaking() {
    if (!this.#waking.length) {
      return;
    }
    const restored = new Set();
    for (const win of lazy.BrowserWindowTracker.orderedWindows ?? []) {
      for (const tab of win.document.querySelectorAll(".tabbrowser-tab")) {
        const id = win.SessionStore?.getCustomTabValue(tab, TAB_VALUE);
        if (id) {
          restored.add(id);
        }
      }
    }
    const lost = this.#waking.filter(item => !restored.has(item.entry.id)).map(item => item.entry);
    this.#waking = [];
    // Not in the restored session: bring them back once more.
    this.entries.push(...lost.filter(entry => !this.get(entry.id)));
    await this.#changed().catch(() => {});
  }

  /** The window that brings tabs back: the most recently used normal one. */
  #wakerWindow() {
    const isUsable = win =>
      win &&
      !win.closed &&
      this.#wakers.has(win) &&
      !lazy.PrivateBrowsingUtils.isWindowPrivate(win);
    const top = lazy.BrowserWindowTracker.getTopWindow({ private: false });
    if (isUsable(top)) {
      return top;
    }
    return [...this.#wakers.keys()].find(isUsable) ?? null;
  }

  /** When an entry should wake: its time, or later if the last try failed. */
  #nextTry(entry) {
    return entry.wakeAt === null ? null : Math.max(entry.wakeAt, this.#retryAt.get(entry.id) ?? 0);
  }

  /** Arms the timer for the next entry that is due. */
  #schedule() {
    this.#timer.cancel();
    const times = this.entries.map(entry => this.#nextTry(entry)).filter(at => at !== null);
    if (!times.length) {
      return;
    }
    // nsITimer takes a 32 bit delay; far away snoozes get re-armed later.
    const delay = Math.min(Math.max(Math.min(...times) - Date.now(), 0), 2 ** 31 - 1);
    this.#timer.initWithCallback(() => this.checkDue(), delay + 50, Ci.nsITimer.TYPE_ONE_SHOT);
  }

  /** Wakes everything that is due. */
  checkDue() {
    // Runs in the same queue as wake(), so a tab is never brought back twice.
    return this.#enqueue(async () => {
      if (!this.#startupDone) {
        return;
      }
      const now = Date.now();
      const due = this.entries.filter(entry => {
        const at = this.#nextTry(entry);
        return at !== null && at <= now;
      });
      if (!due.length) {
        this.#schedule();
        return;
      }
      const window = this.#wakerWindow();
      if (window) {
        await this.#wake(
          due.map(entry => entry.id),
          { window, reason: "timer" }
        );
      }
    });
  }

  /** Runs tasks one after another, after the file is loaded. */
  #enqueue(task) {
    const run = this.#queue.then(() => this.load()).then(task);
    this.#queue = run.catch(e => console.error("Zen Tab Snooze:", e));
    return run;
  }

  /**
   * Brings snoozed tabs back.
   *
   * @param {string[]} ids
   * @param {object} options
   * @param {Window} [options.window] - Where to open them
   * @param {"timer"|"user"|"undo"} [options.reason]
   * @param {boolean} [options.select] - Switch to the (first) tab
   */
  wake(ids, options = {}) {
    return this.#enqueue(() => this.#wake(ids, options));
  }

  async #wake(ids, options) {
    const window = options.window ?? this.#wakerWindow();
    const waker = window && this.#wakers.get(window);
    if (!waker) {
      return [];
    }
    const set = new Set(ids);
    const entries = this.entries.filter(entry => set.has(entry.id));
    if (!entries.length) {
      return [];
    }
    let woken = [];
    try {
      woken = (await waker(entries, options)) ?? [];
    } catch (e) {
      console.error("Zen Tab Snooze: could not wake tabs", e);
    }
    const done = new Set(woken.map(entry => entry.id));
    // Failed ones wait a bit before the next try instead of looping.
    for (const entry of entries) {
      if (done.has(entry.id)) {
        this.#retryAt.delete(entry.id);
      } else {
        this.#retryAt.set(entry.id, Date.now() + RETRY_MS);
      }
    }
    if (woken.length) {
      const wokenAt = Date.now();
      this.entries = this.entries.filter(entry => !done.has(entry.id));
      this.#waking.push(...woken.map(entry => ({ entry, wokenAt })));
      await this.#changed().catch(() => {});
    } else {
      this.#schedule();
    }
    return woken;
  }

  /** The session store wrote its file: woken tabs older than that are safe now. */
  #onSessionWritten() {
    const cutoff = Date.now() - PERSIST_GRACE_MS;
    const before = this.#waking.length;
    this.#waking = this.#waking.filter(item => item.wokenAt > cutoff);
    if (this.#waking.length !== before) {
      this.#save().catch(() => {});
    }
  }

  observe(_subject, topic) {
    switch (topic) {
      case "wake_notification":
        this.checkDue();
        break;
      case "sessionstore-state-write-complete":
        this.#onSessionWritten();
        break;
      case "quit-application-granted":
        this.#timer.cancel();
        this.#safetyTimer.cancel();
        break;
    }
  }
}

export const TabSnooze = new TabSnoozeStore();
