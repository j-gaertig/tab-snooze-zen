// ==UserScript==
// @name           Zen Tab Snooze
// @description    Snooze a tab: it closes now and comes back on its own later, in the same space. Snoozed tabs are listed in the Library.
// @version        0.1.1
// @include        main
// ==/UserScript==

/*
 * Right-click a tab > Snooze Tab, or press Alt+Shift+S (change it in
 * about:keyboard, under File). Pick a preset, "Indefinitely" or "Custom…"
 * (a date and time, or a duration). The tab closes, which frees its memory,
 * and comes back in its space when the time is up, with a toast (and a system
 * notification if Zen isn't focused). Essentials stay where they are: a copy
 * is snoozed and comes back as a normal tab.
 * Library > Snoozed lists everything that is snoozed, to wake, reschedule or
 * remove it. Snoozed tabs survive restarts; the ones that came due while Zen
 * was closed come back on the next start.
 *
 * Optional prefs (about:config), all under "zen.tab-snooze.":
 *   presets              string  "1h,3h,tomorrow,nextweek,indefinitely"
 *                                Comma separated. Named presets: evening,
 *                                tomorrow, weekend, nextweek, indefinitely.
 *                                Durations: 30m, 2h, 1d, 1w and so on.
 *   morning-hour         int     9    when "tomorrow", "weekend" and "next week" wake
 *   evening-hour         int     18   when "this evening" wakes
 *   system-notification  bool    true also notify via the OS when Zen isn't focused
 *   select-on-wake       bool    false switch to the tab when it comes back
 */

const { TabSnooze } = ChromeUtils.importESModule(
  import.meta.url.startsWith("chrome://sine/")
    ? new URL("../resources/zen-tab-snooze/TabSnooze.sys.mjs", import.meta.url).href
    : "chrome://userchrome/content/zen-tab-snooze/TabSnooze.sys.mjs"
);

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
});

const RES = TabSnooze.resourceURL;
const PREF = "zen.tab-snooze.";
const DEFAULT_PRESETS = "1h,3h,tomorrow,nextweek,indefinitely";
const SECTION_ID = "snoozed";
const ZEN_ICONS = "chrome://browser/skin/zen-icons/";
const XUL_NS = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const HTML_NS = "http://www.w3.org/1999/xhtml";
const MS = { m: 60e3, h: 3600e3, d: 86400e3, w: 7 * 86400e3 };

const isPrivate = lazy.PrivateBrowsingUtils.isWindowPrivate(window);

// --- Helpers -----------------------------------------------------------------

const pref = {
  int: (name, fallback) => Services.prefs.getIntPref(PREF + name, fallback),
  bool: (name, fallback) => Services.prefs.getBoolPref(PREF + name, fallback),
  str: (name, fallback) => Services.prefs.getStringPref(PREF + name, fallback),
};

/**
 * Creates an element. Tags with an "html:" prefix are HTML, others XUL.
 * Attribute values of false, null or undefined are left out; "text" sets the
 * text content and "on<event>" adds a listener.
 */
function el(tag, attrs = {}, children = []) {
  const [ns, name] = tag.startsWith("html:") ? [HTML_NS, tag.slice(5)] : [XUL_NS, tag];
  const node = document.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) {
      continue;
    }
    if (key === "text") {
      node.textContent = value;
    } else if (key.startsWith("on")) {
      node.addEventListener(key.slice(2), value);
    } else {
      node.setAttribute(key, value === true ? "true" : value);
    }
  }
  node.append(...children);
  return node;
}

const locale = Services.locale.appLocaleAsBCP47;
const fmt = {
  time: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }),
  hour: new Intl.DateTimeFormat(locale, { hour: "numeric" }),
  weekday: new Intl.DateTimeFormat(locale, { weekday: "long" }),
  weekdayShort: new Intl.DateTimeFormat(locale, { weekday: "short" }),
  date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
  dateYear: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }),
  month: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
  relDay: new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
  rel: new Intl.RelativeTimeFormat(locale, { numeric: "always" }),
  relShort: new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" }),
};

const capitalize = text => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
const pad2 = n => String(n).padStart(2, "0");

/** Whether an event is on the picker button inside an <input type="time">. */
const isTimePickerButton = event => !!event.originalTarget?.closest?.(".datetime-picker-button");

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d;
}

function daysFromToday(ts) {
  return Math.round((startOfDay(ts) - startOfDay(Date.now())) / MS.d);
}

/** "today", "tomorrow", "Saturday" or "12 Dec", for headings and sentences. */
function dayText(ts) {
  const days = daysFromToday(ts);
  if (days >= 0 && days <= 1) {
    return fmt.relDay.format(days, "day");
  }
  if (days > 1 && days < 7) {
    return fmt.weekday.format(ts);
  }
  return new Date(ts).getFullYear() === new Date().getFullYear()
    ? fmt.date.format(ts)
    : fmt.dateYear.format(ts);
}

/** "3:56 PM", "tomorrow 9:00 AM", "Mon 9:00 AM" or "Dec 8 9:00 AM": when a snooze is up. */
function whenText(ts) {
  const days = daysFromToday(ts);
  const time = fmt.time.format(ts);
  if (days === 0) {
    return time;
  }
  if (days === 1) {
    return `${fmt.relDay.format(1, "day")} ${time}`;
  }
  if (days > 1 && days < 7) {
    return `${fmt.weekdayShort.format(ts)} ${time}`;
  }
  return `${dayText(ts)} ${time}`;
}

/** Short hint for menu items whose label does not already specify the date. */
function hintText(ts) {
  if (ts === null) {
    return "";
  }
  const days = daysFromToday(ts);
  if (days === 0) {
    return fmt.time.format(ts);
  }
  if (days > 0 && days < 7) {
    return `${fmt.weekdayShort.format(ts)} ${fmt.time.format(ts)}`;
  }
  return fmt.date.format(ts);
}

/** "in 3 hr.": how long until a snooze is up. */
function countdownText(ts) {
  const diff = ts - Date.now();
  if (diff < MS.h) {
    return fmt.relShort.format(Math.max(1, Math.round(diff / MS.m)), "minute");
  }
  if (diff < MS.d) {
    return fmt.relShort.format(Math.round(diff / MS.h), "hour");
  }
  return fmt.relShort.format(Math.round(diff / MS.d), "day");
}

function atHour(date, hour) {
  const d = new Date(date);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function hourPref(name, fallback) {
  const hour = pref.int(name, fallback);
  return hour >= 0 && hour <= 23 ? hour : fallback;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

const weekInfo = (() => {
  try {
    const loc = new Intl.Locale(locale);
    return loc.getWeekInfo?.() ?? loc.weekInfo;
  } catch {
    return null;
  }
})();
// ISO weekdays: 1 = Monday ... 7 = Sunday.
const FIRST_DAY = weekInfo?.firstDay ?? 1;
const WEEKEND = weekInfo?.weekend ?? [6, 7];
const isoDay = date => date.getDay() || 7;

/** Days from `date` until the next (strictly later) given ISO weekday. */
function daysUntil(date, iso) {
  return (iso - isoDay(date) + 7) % 7 || 7;
}

/**
 * The presets offered, from the "presets" pref.
 *
 * @returns {{id: string, l10nId?: string, label?: string, wakeAt: number|null}[]}
 */
function presets(now = new Date()) {
  const morning = hourPref("morning-hour", 9);
  const evening = hourPref("evening-hour", 18);
  const tomorrow = atHour(addDays(now, 1), morning);
  const list = [];
  const seen = new Set();
  const push = preset => {
    const key = preset.wakeAt === null ? "never" : Math.floor(preset.wakeAt / MS.m);
    if ((preset.wakeAt === null || preset.wakeAt > now.getTime()) && !seen.has(key)) {
      seen.add(key);
      list.push(preset);
    }
  };
  for (const token of pref.str("presets", DEFAULT_PRESETS).split(",")) {
    const id = token.trim().toLowerCase();
    const duration = id.match(/^(\d+)\s*([mhdw])$/);
    if (duration) {
      const [, amount, unit] = duration;
      const wakeAt = now.getTime() + Number(amount) * MS[unit];
      if (!Number.isFinite(new Date(wakeAt).getTime())) {
        continue;
      }
      const units = { m: "minute", h: "hour", d: "day", w: "week" };
      push({
        id,
        label: capitalize(fmt.rel.format(Number(amount), units[unit])),
        wakeAt,
      });
      continue;
    }
    switch (id) {
      case "evening": {
        const at = atHour(now, evening);
        // Only while there is still some of the day left before it.
        if (at - now >= MS.h) {
          push({ id, l10nId: "zen-tab-snooze-preset-evening", wakeAt: at.getTime() });
        }
        break;
      }
      case "tomorrow":
        push({ id, l10nId: "zen-tab-snooze-preset-tomorrow", wakeAt: tomorrow.getTime() });
        break;
      case "weekend": {
        if (WEEKEND.includes(isoDay(now))) {
          break;
        }
        const at = atHour(addDays(now, daysUntil(now, WEEKEND[0])), morning);
        push({ id, l10nId: "zen-tab-snooze-preset-weekend", wakeAt: at.getTime() });
        break;
      }
      case "nextweek": {
        const at = atHour(addDays(now, daysUntil(now, FIRST_DAY)), morning);
        push({ id, l10nId: "zen-tab-snooze-preset-nextweek", wakeAt: at.getTime() });
        break;
      }
      case "indefinitely":
        push({ id, l10nId: "zen-tab-snooze-preset-indefinitely", wakeAt: null });
        break;
    }
  }
  return list;
}

/** Keep Zen's placement, animation and timeout, with a localized text action. */
async function toast(messageId, { button, ...options } = {}) {
  try {
    const manager = window.gZenUIManager;
    if (button) {
      options.button = {
        id: button.id,
        command: async event => {
          const action = event.currentTarget;
          if (action.disabled) {
            return;
          }
          action.disabled = true;
          try {
            await button.command();
            if (action.isConnected) {
              manager.hideToast?.(messageId);
            }
          } catch {
            action.disabled = false;
            saveFailed();
          }
        },
      };
    }
    const shown = manager?.showToast(messageId, options);
    // Zen builds the XUL button synchronously and reuses the toast by message id.
    const action = document.querySelector(
      `#zen-toast-container .zen-toast:has(label[data-l10n-id="${messageId}"]) > button`
    );
    if (action && button) {
      const label = button.id.endsWith("-show") ? "show" : "undo";
      document.l10n.setAttributes(action, `zen-tab-snooze-toast-${label}`);
    } else {
      action?.remove();
    }
    await shown;
  } catch (e) {
    console.error("Zen Tab Snooze: toast failed", e);
  }
}

function saveFailed() {
  toast("zen-tab-snooze-toast-save-failed", { timeout: 4000 });
}

/** "github.com" for "https://www.github.com/...". */
function hostOf(url) {
  try {
    return Services.io.newURI(url).displayHost.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

const SAFE_DATA_ICON =
  /^data:image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|bmp|avif);base64,[A-Za-z0-9+/=]+$/;
const SAFE_CHROME_ICON = /^chrome:\/\/(?:browser|global|branding|mozapps)\/[^\s"'<>]+$/;

function urlScheme(url) {
  if (typeof url !== "string") {
    return "";
  }
  try {
    return Services.io.newURI(url).scheme;
  } catch {
    return "";
  }
}

function isHttpUrl(url) {
  const scheme = urlScheme(url);
  return scheme === "http" || scheme === "https";
}

function isSafeIcon(url) {
  if (typeof url !== "string" || !url || url.length >= 100_000) {
    return false;
  }
  if (SAFE_DATA_ICON.test(url)) {
    return true;
  }
  if (SAFE_CHROME_ICON.test(url) && !url.includes("..")) {
    return true;
  }
  return url.startsWith("page-icon:") && isHttpUrl(url.slice("page-icon:".length));
}

function safeIconUrl(icon, pageUrl) {
  if (isSafeIcon(icon)) {
    return icon;
  }
  return isHttpUrl(pageUrl) ? `page-icon:${pageUrl}` : `${ZEN_ICONS}selectable/globe.svg`;
}

const SAFE_ABOUT_PAGES = new Set([
  "about:addons",
  "about:config",
  "about:downloads",
  "about:home",
  "about:keyboard",
  "about:newtab",
  "about:preferences",
  "about:profiles",
  "about:protections",
  "about:settings",
  "about:support",
]);

function fallbackHistoryEntry(url, title, userContextId = 0) {
  if (typeof url !== "string") {
    return null;
  }
  let uri;
  try {
    uri = Services.io.newURI(url);
  } catch {
    return null;
  }
  if (uri.scheme === "http" || uri.scheme === "https") {
    const principal = Services.scriptSecurityManager.createNullPrincipal({ userContextId });
    return {
      url,
      title,
      triggeringPrincipal_base64: E10SUtils.serializePrincipal(principal),
    };
  }
  if (uri.scheme === "about" && SAFE_ABOUT_PAGES.has(uri.spec.split(/[?#]/, 1)[0].toLowerCase())) {
    return {
      url,
      title,
      triggeringPrincipal_base64: E10SUtils.SERIALIZED_SYSTEMPRINCIPAL,
    };
  }
  return null;
}

/** Zen's spaces (workspaces), or none if this Zen has no such thing. */
function spaces() {
  try {
    return window.gZenWorkspaces?.getWorkspaces() ?? [];
  } catch {
    return [];
  }
}

function spaceById(id) {
  return spaces().find(space => space.uuid === id) ?? null;
}

// --- Snoozing ----------------------------------------------------------------

/** Whether a tab can be snoozed: not in a private window, not empty, not a Glance. */
function canSnooze(tab) {
  return (
    !isPrivate &&
    tab?.isConnected &&
    tab.ownerDocument === document &&
    !tab.closing &&
    tab.linkedBrowser &&
    !tab.hasAttribute("zen-empty-tab") &&
    !tab.hasAttribute("zen-glance-tab") &&
    !tab.hasAttribute("glance-id")
  );
}

/** The page a tab shows, also for tabs that aren't loaded yet. */
function tabUrl(tab, state) {
  const entries = state.entries ?? [];
  const entry = entries[(state.index || entries.length) - 1];
  const current = tab.linkedBrowser?.currentURI?.spec;
  return current && current !== "about:blank" ? current : entry?.url || current || "";
}

function getTabStateFlusher() {
  for (const url of [
    "moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs",
    "resource:///modules/sessionstore/TabStateFlusher.sys.mjs",
  ]) {
    try {
      return ChromeUtils.importESModule(url).TabStateFlusher;
    } catch {}
  }
}

/** Avoid closing or restoring an empty tab when history hasn't been recorded yet. */
function ensureHistory(state, url, title) {
  if (state.entries?.length) {
    return;
  }
  const fallback = fallbackHistoryEntry(url, title, state.userContextId || 0);
  if (!fallback) {
    throw new Error("No restorable tab history");
  }
  state.entries = [fallback];
  state.index = 1;
}

/**
 * Turns a tab into what is saved for it: its session store state plus what
 * the Library shows and where it goes back to.
 */
function entryFromTab(tab, wakeAt) {
  const state = JSON.parse(SessionStore.getTabState(tab));
  // A fresh tab gets a fresh id when it comes back, like a duplicated one.
  state.zenSyncId = null;
  delete state._zenIsActiveTab;
  // Drop the mark from an earlier wake; the next wake sets a new one.
  delete state.extData?.[TabSnooze.tabValueKey];
  // Essentials stay put; what is snoozed is a copy that comes back as a normal tab.
  const copy = tab.hasAttribute("zen-essential");
  if (copy) {
    state.zenEssential = false;
    state.pinned = false;
    state.zenPinnedIcon = null;
    delete state._zenPinnedInitialState;
    delete state.groupId;
  }
  const url = tabUrl(tab, state);
  ensureHistory(state, url, tab.label);
  const image = tab.getAttribute("image") || state.image || "";
  const activeSpace = window.gZenWorkspaces?.activeWorkspace || "";
  return {
    id: Services.uuid.generateUUID().toString().slice(1, -1),
    url,
    title: tab.zenStaticLabel || tab.label || url,
    icon: isSafeIcon(image) ? image : "",
    workspaceId: copy ? activeSpace : tab.getAttribute("zen-workspace-id") || activeSpace,
    copy,
    pinned: !copy && !!tab.pinned,
    snoozedAt: Date.now(),
    wakeAt,
    state,
  };
}

const snoozing = new WeakSet();
const flusher = getTabStateFlusher();

/**
 * Snoozes tabs: saves them and closes them. Essentials are copied instead and
 * stay open.
 *
 * @param {MozTabbrowserTab[]} tabs
 * @param {number|null} wakeAt - When they come back (ms since epoch), null for never
 */
async function snoozeTabs(tabs, wakeAt) {
  // Tabs already being snoozed are left alone, so they can't be saved twice.
  tabs = [...new Set(tabs)].filter(tab => canSnooze(tab) && !snoozing.has(tab));
  if (!tabs.length || (wakeAt !== null && !(Number.isFinite(wakeAt) && wakeAt > Date.now()))) {
    return;
  }
  for (const tab of tabs) {
    snoozing.add(tab);
  }
  try {
    await snoozeReservedTabs(tabs, wakeAt);
  } finally {
    for (const tab of tabs) {
      snoozing.delete(tab);
    }
  }
}

async function snoozeReservedTabs(tabs, wakeAt) {
  const closing = tabs.filter(tab => !tab.hasAttribute("zen-essential"));
  // Pages with unsaved changes get to ask first, like when closing them.
  if (closing.length && (await gBrowser.runBeforeUnloadForTabs(closing))) {
    return;
  }
  let entries;
  const selected = gBrowser.selectedTab;
  try {
    if (flusher) {
      await Promise.all(tabs.filter(canSnooze).map(tab => flusher.flush(tab.linkedBrowser)));
    }
    tabs = tabs.filter(canSnooze);
    if (!tabs.length || (wakeAt !== null && wakeAt <= Date.now())) {
      return;
    }
    entries = tabs.map(tab => entryFromTab(tab, wakeAt));
    await TabSnooze.add(entries);
  } catch (e) {
    // Not saved, so the tabs must stay open.
    console.error("Zen Tab Snooze: could not save, tabs stay open", e);
    toast("zen-tab-snooze-toast-failed", { timeout: 4000 });
    return;
  }
  const toClose = tabs.filter((tab, index) => !entries[index].copy && canSnooze(tab));
  if (toClose.length) {
    gBrowser.removeTabs(toClose, {
      animate: true,
      skipPermitUnload: true,
      skipSessionStore: true,
      closeWindowWithLastTab: false,
    });
  }

  const selectedId = entries[tabs.indexOf(selected)]?.id;
  const copies = entries.filter(entry => entry.copy).map(entry => entry.id);
  const closed = entries.filter(entry => !entry.copy).map(entry => entry.id);
  const select = toClose.includes(selected);
  showSnoozedToast(entries.length, wakeAt, async () => {
    // Copies of essentials are simply dropped again; closed tabs come back.
    if (copies.length) {
      await TabSnooze.remove(copies);
    }
    if (closed.length) {
      await TabSnooze.wake(closed, { window, reason: "undo", select, selectedId });
    }
  });
}

/** "Snoozed until …", with an undo button if `undo` is given. */
function showSnoozedToast(tabCount, wakeAt, undo) {
  const id =
    wakeAt === null ? "zen-tab-snooze-toast-undo-indefinitely" : "zen-tab-snooze-toast-undo";
  toast(
    wakeAt === null ? "zen-tab-snooze-toast-snoozed-indefinitely" : "zen-tab-snooze-toast-snoozed",
    {
      l10nArgs: wakeAt === null ? { tabCount } : { tabCount, when: whenText(wakeAt) },
      timeout: 4000,
      button: undo ? { id, command: undo } : undefined,
    }
  );
}

// --- Waking ------------------------------------------------------------------

/**
 * Brings one snoozed tab back into this window, in its space, without
 * switching to it.
 *
 * @returns {MozTabbrowserTab}
 */
function restoreEntry(entry, index) {
  const state = structuredClone(entry.state);
  const workspaces = window.gZenWorkspaces;
  const workspaceId = spaceById(entry.workspaceId)
    ? entry.workspaceId
    : workspaces?.activeWorkspace || entry.workspaceId;
  if (workspaceId) {
    state.zenWorkspace = workspaceId;
  }
  const tabGroup = state.groupId
    ? gBrowser.tabGroups?.find(group => String(group.id) === String(state.groupId))
    : undefined;
  if (!tabGroup) {
    delete state.groupId;
  }
  const userContextId = state.userContextId || 0;
  state.hidden = false;
  ensureHistory(state, entry.url, entry.title);
  // Snoozes from before essentials were copied may still carry the flag.
  if (state.zenEssential) {
    state.zenEssential = false;
    state.pinned = false;
  }
  // No zenWorkspaceId here: Zen would switch to that space. The tab is moved
  // into its space quietly instead. For the same reason Zen mustn't pick a
  // space from the tab's container while it is added.
  const addTab = () =>
    gBrowser.addTrustedTab(null, {
      pinned: !!state.pinned,
      userContextId,
      skipLoad: true,
      skipRoute: true,
      skipAnimation: index > 0,
      tabGroup,
    });
  let tab;
  if (workspaces?.shouldForceContainerTabsToWorkspace && workspaces.getContextIdIfNeeded) {
    const original = Object.getOwnPropertyDescriptor(workspaces, "getContextIdIfNeeded");
    workspaces.getContextIdIfNeeded = () => [userContextId, false, undefined];
    try {
      tab = addTab();
    } finally {
      if (original) {
        Object.defineProperty(workspaces, "getContextIdIfNeeded", original);
      } else {
        delete workspaces.getContextIdIfNeeded;
      }
    }
  } else {
    tab = addTab();
  }
  try {
    if (workspaceId && workspaces?.moveTabToWorkspace) {
      workspaces.moveTabToWorkspace(tab, workspaceId);
    }
    SessionStore.setTabState(tab, state);
    // Lets the next start tell whether this tab made it into the session.
    SessionStore.setCustomTabValue(tab, TabSnooze.tabValueKey, entry.id);
  } catch (e) {
    // Don't leave a blank tab behind for every failed try.
    gBrowser.removeTab(tab, {
      animate: false,
      skipSessionStore: true,
      closeWindowWithLastTab: false,
    });
    throw e;
  }
  return tab;
}

/** Switches to a tab, and to its space first if needed. */
async function selectTab(tab) {
  if (!tab?.isConnected) {
    return;
  }
  try {
    await window.gZenWorkspaces?.switchTabIfNeeded?.(tab);
  } catch (e) {
    console.error(e);
  }
  gBrowser.selectedTab = tab;
  window.focus();
}

/**
 * The waker this window lends to TabSnooze.
 *
 * @param {object[]} entries
 * @param {object} options
 * @param {"timer"|"user"|"undo"} [options.reason] - Only "timer" notifies
 * @param {boolean} [options.select] - Switch to the first tab
 * @param {boolean} [options.keepLibraryOpen] - For waking from the Library in the background
 * @returns {Promise<object[]>} The entries that came back
 */
async function wakeEntries(
  entries,
  { reason = "user", select = false, selectedId, keepLibraryOpen = false } = {}
) {
  const woken = [];
  const tabs = [];
  const restoreAll = () =>
    entries.forEach((entry, index) => {
      try {
        const tab = restoreEntry(entry, index);
        woken.push(entry);
        tabs.push(tab);
      } catch (e) {
        console.error("Zen Tab Snooze: could not restore", entry.id, e);
      }
    });
  // The Library closes when a tab opens, unless the tab is opened inside this.
  const library = keepLibraryOpen ? document.querySelector("zen-library") : null;
  if (library?.keepOpenWhile) {
    library.keepOpenWhile(restoreAll);
  } else {
    restoreAll();
  }
  if (tabs.length < entries.length && reason !== "timer") {
    toast("zen-tab-snooze-toast-wake-failed", { timeout: 4000 });
  }
  if (!tabs.length) {
    return woken;
  }
  select ||= reason === "timer" && pref.bool("select-on-wake", false);
  if (select) {
    await selectTab(tabs[woken.findIndex(entry => entry.id === selectedId)] ?? tabs[0]);
  }
  if (reason === "timer") {
    for (const tab of tabs) {
      if (!tab.selected) {
        markWokenTab(tab);
      }
    }
    notifyWoke(woken, tabs);
  }
  return woken;
}

/** "Tab is back": a toast, and a system notification while Zen isn't focused. */
function notifyWoke(entries, tabs) {
  const args = { tabCount: entries.length };
  toast("zen-tab-snooze-toast-woke", {
    l10nArgs: args,
    timeout: 6000,
    button: tabs[0].selected
      ? undefined
      : { id: "zen-tab-snooze-toast-show", command: () => selectTab(tabs[0]) },
  });

  if (!pref.bool("system-notification", true) || Services.focus.activeWindow) {
    return;
  }
  document.l10n
    .formatValue("zen-tab-snooze-notification-title", args)
    .then(title => {
      const alerts = Cc["@mozilla.org/alerts-service;1"].getService(Ci.nsIAlertsService);
      const alert = Cc["@mozilla.org/alert-notification;1"].createInstance(Ci.nsIAlertNotification);
      const body = entries
        .map(entry => entry.title || entry.url)
        .slice(0, 4)
        .join("\n");
      alert.init("zen-tab-snooze", "", title, body, true, "", "auto", "", null, null, false);
      alerts.showAlert(alert, {
        observe: (_subject, topic) => {
          if (topic === "alertclickcallback") {
            selectTab(tabs[0]);
          }
        },
      });
    })
    .catch(e => console.error("Zen Tab Snooze: notification failed", e));
}

/** A returned tab can be acknowledged without switching to it. */
function markWokenTab(tab) {
  const content = tab.querySelector(".tab-content");
  const alarm = el("html:button", {
    type: "button",
    class: "zts-wake-alarm",
    "data-l10n-id": "zen-tab-snooze-dismiss-alarm",
    // Zen selects tabs on mousedown, before the click reaches the button.
    onmousedown(event) {
      if (event.button === 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onclick(event) {
      event.stopPropagation();
      dismiss();
    },
  });
  function dismiss() {
    tab.removeEventListener("TabSelect", dismiss);
    tab.removeAttribute("zen-tab-snooze-woke");
    alarm.remove();
  }
  tab.setAttribute("zen-tab-snooze-woke", "true");
  content.insertBefore(alarm, content.querySelector(".tab-close-button"));
  tab.addEventListener("TabSelect", dismiss);
}

// --- Snooze menu -------------------------------------------------------------

/**
 * Fills a menupopup with the presets and "Custom…".
 *
 * @param {Element} popup
 * @param {function(number|null)} choose - Called with the chosen wakeAt
 * @param {function()} custom - Called for "Custom…"
 */
function fillSnoozeMenu(popup, choose, custom) {
  popup.replaceChildren();
  for (const preset of presets()) {
    const hint =
      preset.id === "tomorrow" ? fmt.time.format(preset.wakeAt) : hintText(preset.wakeAt);
    const item = el("menuitem", { acceltext: hint || undefined });
    if (preset.l10nId) {
      document.l10n.setAttributes(item, `${preset.l10nId}-item`);
    } else {
      item.setAttribute("label", preset.label);
    }
    item.addEventListener("command", () => choose(preset.wakeAt));
    popup.append(item);
  }
  if (popup.childElementCount) {
    popup.append(el("menuseparator"));
  }
  const item = el("menuitem", { "data-l10n-id": "zen-tab-snooze-custom-item" });
  // Let the menu finish closing before the panel opens.
  item.addEventListener("command", () => setTimeout(custom, 0));
  popup.append(item);
}

/** Opens a popup next to `anchor`, or in the middle of the window if it can't be seen. */
function openNextTo(popup, anchor) {
  const visible =
    anchor?.isConnected &&
    anchor.checkVisibility?.({ checkVisibilityCSS: true }) !== false &&
    anchor.getBoundingClientRect().width > 0;
  if (visible) {
    const onRight = !!window.gZenVerticalTabsManager?._prefsRightSide;
    popup.openPopup(anchor, { position: onRight ? "start_before" : "end_before" });
  } else {
    popup.openPopupAtScreen(
      window.mozInnerScreenX + window.innerWidth / 2 - 180,
      window.mozInnerScreenY + window.innerHeight / 4,
      false
    );
  }
}

let snoozeMenu = null;

/**
 * The same choices as the context menu, as a menu of its own: for the hotkey
 * and for changing the time of a snoozed tab in the Library.
 *
 * @param {object} target - { tabs } to snooze, or { entryIds } to reschedule
 * @param {Element|null} anchor
 */
function openSnoozeMenu(target, anchor) {
  if (!snoozeMenu) {
    snoozeMenu = el("menupopup", { id: "zen-tab-snooze-menu" });
    document.getElementById("mainPopupSet").appendChild(snoozeMenu);
  }
  const act = wakeAt =>
    target.entryIds ? rescheduleEntries(target.entryIds, wakeAt) : snoozeTabs(target.tabs, wakeAt);
  fillSnoozeMenu(snoozeMenu, act, () => customPanel.open(target, anchor));
  openNextTo(snoozeMenu, anchor);
}

// --- Custom time panel -------------------------------------------------------

/**
 * "Custom…": a date and time, or a duration. One panel per window.
 */
const customPanel = {
  panel: null,
  calendar: null,
  clock: null,
  // What the panel acts on: { tabs } to snooze or { entryIds } to reschedule.
  target: null,
  mode: "date",
  unit: "h",
  view: null,
  selectedDay: null,

  build() {
    if (this.panel) {
      return this.panel;
    }
    const field = (labelId, control) => {
      const labelElId = `${labelId}-label`;
      (control.querySelector?.("input") ?? control).setAttribute("aria-labelledby", labelElId);
      return el("html:div", { class: "zts-field" }, [
        el("html:label", { id: labelElId, "data-l10n-id": labelId }),
        control,
      ]);
    };
    const units = { m: "minutes", h: "hours", d: "days", w: "weeks" };
    const items = Object.entries(units).map(([value, name]) =>
      el("menuitem", { value, "data-l10n-id": `zen-tab-snooze-unit-${name}` })
    );
    const unitList = el("menulist", { class: "zts-input zts-unit", sizetopopup: "none" }, [
      el("menupopup", {}, items),
    ]);
    unitList.addEventListener("command", () => {
      this.unit = unitList.value;
      this.updateSummary();
    });

    const panel = el("panel", {
      id: "zen-tab-snooze-panel",
      type: "arrow",
      orient: "vertical",
      role: "dialog",
      "aria-labelledby": "zen-tab-snooze-panel-heading",
    });
    const body = el("html:div", { class: "zts-panel" }, [
      el("html:div", { class: "zts-header" }, [
        el("html:div", { class: "zts-title", id: "zen-tab-snooze-panel-heading" }),
        el("html:div", { class: "zts-subtitle" }),
      ]),
      el(
        "html:div",
        { class: "zts-modes", role: "group", "aria-labelledby": "zen-tab-snooze-panel-heading" },
        [
          el("html:button", {
            class: "zts-mode",
            "data-mode": "date",
            "data-l10n-id": "zen-tab-snooze-panel-mode-date",
            onclick: () => this.setMode("date"),
          }),
          el("html:button", {
            class: "zts-mode",
            "data-mode": "duration",
            "data-l10n-id": "zen-tab-snooze-panel-mode-duration",
            onclick: () => this.setMode("duration"),
          }),
        ]
      ),
      // Both modes are two fields side by side, so the panel keeps its size.
      el("html:div", { class: "zts-fields", "data-mode": "date" }, [
        field(
          "zen-tab-snooze-panel-date",
          el(
            "html:button",
            { class: "zts-input zts-date-button", onclick: () => this.toggleCalendar() },
            [
              el("html:span", { class: "zts-date-text" }),
              el("html:img", { src: `${RES}calendar.svg`, alt: "" }),
            ]
          )
        ),
        field(
          "zen-tab-snooze-panel-time",
          el("html:input", {
            type: "time",
            class: "zts-input zts-time",
            required: true,
            oninput: () => this.updateSummary(),
          })
        ),
      ]),
      el("html:div", { class: "zts-fields", "data-mode": "duration" }, [
        field(
          "zen-tab-snooze-panel-duration",
          el("html:div", { class: "zts-input zts-stepper" }, [
            el("html:button", {
              class: "zts-step",
              text: "−",
              tabindex: "-1",
              onclick: () => this.stepAmount(-1),
            }),
            el("html:input", {
              class: "zts-amount",
              type: "text",
              inputmode: "numeric",
              maxlength: "3",
              value: "2",
              oninput: event => {
                event.target.value = event.target.value.replace(/\D/g, "");
                this.updateSummary();
              },
            }),
            el("html:button", {
              class: "zts-step",
              text: "+",
              tabindex: "-1",
              onclick: () => this.stepAmount(1),
            }),
          ])
        ),
        field("zen-tab-snooze-panel-unit", unitList),
      ]),
      el("html:div", { class: "zts-footer" }, [
        el("html:span", { class: "zts-summary", role: "status" }),
        el("html:button", {
          class: "zts-button",
          "data-l10n-id": "zen-tab-snooze-panel-cancel",
          onclick: () => panel.hidePopup(),
        }),
        el("html:button", { class: "zts-button zts-confirm", onclick: () => this.confirm() }),
      ]),
    ]);

    const calendar = el(
      "panel",
      { class: "zts-calendar", type: "arrow", orient: "vertical", noautofocus: true },
      [
        el("html:div", { class: "zts-cal" }, [
          el("html:div", { class: "zts-cal-header" }, [
            el(
              "html:button",
              {
                class: "zts-cal-nav",
                "data-dir": "-1",
                "data-l10n-id": "zen-tab-snooze-panel-prev-month",
                onclick: () => this.moveMonth(-1),
              },
              [el("html:img", { src: `${ZEN_ICONS}arrow-left.svg`, alt: "" })]
            ),
            el("html:span", { class: "zts-cal-month" }),
            el(
              "html:button",
              {
                class: "zts-cal-nav",
                "data-dir": "1",
                "data-l10n-id": "zen-tab-snooze-panel-next-month",
                onclick: () => this.moveMonth(1),
              },
              [el("html:img", { src: `${ZEN_ICONS}arrow-right.svg`, alt: "" })]
            ),
          ]),
          el("html:div", { class: "zts-cal-grid" }),
        ]),
      ]
    );

    // Our own time picker, so it looks like the calendar instead of the
    // system-styled one that comes with <input type="time">.
    const hourList = el("html:div", { class: "zts-clock-col", "data-part": "hours" });
    const minuteList = el("html:div", { class: "zts-clock-col", "data-part": "minutes" });
    const clockItem = (value, text, onclick) =>
      el("html:button", {
        class: "zts-cal-day zts-clock-item",
        "data-value": value,
        text,
        onclick,
      });
    const hour12 = fmt.time.resolvedOptions().hour12;
    for (let h = 0; h < 24; h++) {
      const text = hour12 ? fmt.hour.format(new Date(2000, 0, 1, h)) : pad2(h);
      hourList.append(clockItem(h, text, () => this.setTime(h, null)));
    }
    for (let m = 0; m < 60; m++) {
      minuteList.append(
        clockItem(m, pad2(m), () => {
          this.setTime(null, m);
          clock.hidePopup();
          this.$(".zts-time").focus();
        })
      );
    }
    const clock = el(
      "panel",
      { class: "zts-calendar zts-clock", type: "arrow", orient: "vertical", noautofocus: true },
      [
        el("html:div", { class: "zts-cal zts-clock-cols" }, [
          el("html:span", {
            class: "zts-cal-weekday",
            "data-l10n-id": "zen-tab-snooze-clock-hours",
          }),
          el("html:span", {
            class: "zts-cal-weekday",
            "data-l10n-id": "zen-tab-snooze-clock-minutes",
          }),
          hourList,
          minuteList,
        ]),
      ]
    );
    clock.addEventListener("popupshown", () => {
      for (const item of clock.querySelectorAll('.zts-clock-item[aria-pressed="true"]')) {
        const list = item.parentNode;
        list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
      }
    });
    clock.addEventListener("popupshowing", () => this.$(".zts-time").toggleAttribute("open", true));
    clock.addEventListener("popuphidden", () => this.$(".zts-time").removeAttribute("open"));

    panel.append(body, calendar, clock);
    // A click anywhere else in the panel closes the calendar and the time
    // picker, and only one of them is ever open.
    body.addEventListener("mousedown", event => {
      if (!event.target.closest?.(".zts-date-button")) {
        calendar.hidePopup();
      }
      if (!isTimePickerButton(event)) {
        clock.hidePopup();
      }
    });
    // Open our time picker where <input type="time"> would open its own.
    body.addEventListener(
      "click",
      event => {
        if (isTimePickerButton(event)) {
          event.preventDefault();
          this.toggleClock();
        }
      },
      true
    );
    body.addEventListener(
      "keydown",
      event => {
        if (
          event.target.classList?.contains("zts-time") &&
          (event.key === " " || (event.key === "Enter" && isTimePickerButton(event)))
        ) {
          event.preventDefault();
          this.toggleClock();
        }
      },
      true
    );
    panel.addEventListener("keydown", event => this.onKeyDown(event));
    let refresh;
    panel.addEventListener("popupshown", event => {
      if (event.target !== panel) {
        return;
      }
      // A shortcut that opened the menu before can still hand focus back to
      // the page, so check again a moment later.
      const focus = () => {
        if (panel.state === "open" && !panel.contains(document.activeElement)) {
          this.focusField();
        }
      };
      focus();
      setTimeout(focus, 50);
      refresh = setInterval(() => this.updateSummary(), 15000);
    });
    panel.addEventListener("popuphidden", event => {
      if (event.target === panel) {
        clearInterval(refresh);
        this.target = null;
      }
    });
    document.getElementById("mainPopupSet").appendChild(panel);
    this.panel = panel;
    this.calendar = calendar;
    this.clock = clock;
    return panel;
  },

  $(selector) {
    return this.panel.querySelector(selector);
  },

  /**
   * @param {object} target - { tabs } to snooze, or { entryIds } to reschedule
   * @param {Element|null} anchor
   * @param {{mode?: "date"|"duration"}} options
   */
  open(target, anchor, { mode = null } = {}) {
    this.build();
    this.target = target;
    const rescheduling = !!target.entryIds;
    const count = rescheduling ? target.entryIds.length : target.tabs.length;
    document.l10n.setAttributes(
      this.$(".zts-title"),
      rescheduling ? "zen-tab-snooze-panel-reschedule-title" : "zen-tab-snooze-panel-title",
      { tabCount: count }
    );
    this.$(".zts-subtitle").textContent =
      count === 1
        ? (rescheduling ? TabSnooze.get(target.entryIds[0])?.title : target.tabs[0].label) || ""
        : "";
    document.l10n.setAttributes(
      this.$(".zts-confirm"),
      rescheduling ? "zen-tab-snooze-panel-save" : "zen-tab-snooze-panel-confirm"
    );

    const current = rescheduling ? TabSnooze.get(target.entryIds[0])?.wakeAt : null;
    const start = new Date(current && current > Date.now() ? current : Date.now() + MS.h);
    if (!current) {
      // A round time an hour or so from now.
      start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
    }
    this.selectedDay = startOfDay(start);
    this.view = new Date(start.getFullYear(), start.getMonth(), 1);
    this.$(".zts-time").value = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
    this.$(".zts-unit").value = this.unit;
    this.setMode(mode ?? (rescheduling ? "date" : this.mode));
    openNextTo(this.panel, anchor);
  },

  /** @param {"date"|"duration"} mode */
  setMode(mode) {
    this.mode = mode;
    for (const button of this.panel.querySelectorAll(".zts-mode")) {
      const selected = button.dataset.mode === mode;
      button.setAttribute("aria-pressed", String(selected));
    }
    for (const fields of this.panel.querySelectorAll(".zts-fields")) {
      fields.toggleAttribute("inactive", fields.dataset.mode !== mode);
    }
    this.calendar.hidePopup();
    this.clock.hidePopup();
    this.renderDate();
    this.updateSummary();
    if (this.panel.state === "open") {
      this.focusField();
    }
  },

  focusField() {
    const input = this.mode === "duration" ? this.$(".zts-amount") : this.$(".zts-time");
    input.focus();
    if (this.mode === "duration") {
      input.select();
    }
  },

  stepAmount(delta) {
    const input = this.$(".zts-amount");
    input.value = String(Math.min(999, Math.max(1, (parseInt(input.value, 10) || 0) + delta)));
    this.updateSummary();
  },

  renderDate() {
    this.$(".zts-date-text").textContent = fmt.dateYear.format(this.selectedDay);
  },

  toggleCalendar() {
    if (this.calendar.state === "open" || this.calendar.state === "showing") {
      this.calendar.hidePopup();
      return;
    }
    this.view = new Date(this.selectedDay.getFullYear(), this.selectedDay.getMonth(), 1);
    this.renderCalendar();
    this.clock.hidePopup();
    this.calendar.openPopup(this.$(".zts-date-button"), { position: "after_start" });
  },

  toggleClock() {
    if (this.clock.state === "open" || this.clock.state === "showing") {
      this.clock.hidePopup();
      return;
    }
    this.renderClock();
    this.calendar.hidePopup();
    this.clock.openPopup(this.$(".zts-time"), { position: "after_start" });
  },

  renderClock() {
    const [hours, minutes] = this.$(".zts-time").value.split(":");
    for (const item of this.clock.querySelectorAll(".zts-clock-item")) {
      const isMinute = item.parentNode.dataset.part === "minutes";
      const value = Number(item.dataset.value);
      const selected = pad2(value) === (isMinute ? minutes : hours);
      // Keep five-minute steps, but always include a manually entered minute.
      item.hidden = isMinute && value % 5 !== 0 && !selected;
      item.setAttribute("aria-pressed", String(selected));
    }
  },

  /** Sets the hours or the minutes of the time field, keeping the other. */
  setTime(hours, minutes) {
    const input = this.$(".zts-time");
    const [h, m] = (input.value || "").split(":").map(Number);
    input.value = `${pad2(hours ?? h ?? 0)}:${pad2(minutes ?? (Number.isFinite(m) ? m : 0))}`;
    this.renderClock();
    this.updateSummary();
  },

  moveMonth(delta) {
    this.view = new Date(this.view.getFullYear(), this.view.getMonth() + delta, 1);
    this.renderCalendar();
  },

  renderCalendar() {
    const today = startOfDay(Date.now());
    const view = this.view;
    const $ = selector => this.calendar.querySelector(selector);
    $(".zts-cal-month").textContent = capitalize(fmt.month.format(view));
    // Can't go back past the current month.
    $('.zts-cal-nav[data-dir="-1"]').disabled =
      view.getFullYear() === today.getFullYear() && view.getMonth() <= today.getMonth();

    const grid = $(".zts-cal-grid");
    grid.replaceChildren();
    const firstWeekday = addDays(today, (FIRST_DAY - isoDay(today) + 7) % 7);
    for (let i = 0; i < 7; i++) {
      grid.append(
        el("html:span", {
          class: "zts-cal-weekday",
          text: fmt.weekdayShort.format(addDays(firstWeekday, i)).replace(/\.$/, ""),
        })
      );
    }
    const lead = (isoDay(view) - FIRST_DAY + 7) % 7;
    let day = addDays(view, -lead);
    for (let i = 0; i < 42; i++, day = addDays(day, 1)) {
      if (i === 35 && day.getMonth() !== view.getMonth()) {
        break;
      }
      const date = new Date(day);
      grid.append(
        el("html:button", {
          class: "zts-cal-day",
          text: String(date.getDate()),
          disabled: date < today,
          "other-month": date.getMonth() !== view.getMonth(),
          today: date.getTime() === today.getTime(),
          "aria-label": fmt.dateYear.format(date),
          "aria-pressed": String(date.getTime() === this.selectedDay.getTime()),
          onclick: () => {
            this.selectedDay = date;
            this.calendar.hidePopup();
            this.renderDate();
            this.updateSummary();
            this.$(".zts-time").focus();
          },
        })
      );
    }
  },

  wakeAt() {
    if (this.mode === "duration") {
      const amount = parseInt(this.$(".zts-amount").value, 10);
      return amount > 0 ? Date.now() + amount * MS[this.unit] : null;
    }
    const [hours, minutes] = (this.$(".zts-time").value || "").split(":").map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
      return null;
    }
    const at = new Date(this.selectedDay);
    at.setHours(hours, minutes, 0, 0);
    // A local time skipped by the spring clock change must not silently shift.
    if (at.getHours() !== hours || at.getMinutes() !== minutes) {
      return null;
    }
    return at.getTime();
  },

  updateSummary() {
    const wakeAt = this.wakeAt();
    const ok = wakeAt !== null && wakeAt > Date.now();
    const summary = this.$(".zts-summary");
    if (ok) {
      document.l10n.setAttributes(summary, "zen-tab-snooze-panel-summary", {
        when: whenText(wakeAt).replaceAll(" ", "\u00a0"),
      });
    } else {
      const error =
        wakeAt !== null ? "past" : this.mode === "duration" ? "invalid-duration" : "invalid-time";
      document.l10n.setAttributes(summary, `zen-tab-snooze-panel-${error}`);
    }
    summary.toggleAttribute("invalid", !ok);
    this.$(".zts-confirm").disabled = !ok;
  },

  confirm() {
    const wakeAt = this.wakeAt();
    if (!(wakeAt > Date.now())) {
      this.updateSummary();
      return;
    }
    const target = this.target;
    this.panel.hidePopup();
    if (target?.entryIds) {
      rescheduleEntries(target.entryIds, wakeAt);
    } else if (target) {
      snoozeTabs(target.tabs, wakeAt);
    }
  },

  onKeyDown(event) {
    if (event.defaultPrevented) {
      return;
    }
    if (
      event.target.classList?.contains("zts-amount") &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      event.preventDefault();
      this.stepAmount(event.key === "ArrowUp" ? 1 : -1);
      return;
    }
    const tag = event.target.localName;
    if (
      event.key === "Enter" &&
      tag !== "button" &&
      tag !== "menulist" &&
      !this.calendar.contains(event.target) &&
      !this.clock.contains(event.target)
    ) {
      event.preventDefault();
      this.confirm();
    }
  },
};

/** Gives snoozed tabs a new time. */
async function rescheduleEntries(ids, wakeAt) {
  try {
    const count = await TabSnooze.reschedule(ids, wakeAt);
    if (count) {
      showSnoozedToast(count, wakeAt);
    }
  } catch {
    saveFailed();
  }
}

/** Opens the snooze menu for the selected tab(s), from the hotkey or the menu bar. */
function snoozeSelectedTabs() {
  if (isPrivate) {
    return;
  }
  const tabs = (
    gBrowser.selectedTabs?.length ? gBrowser.selectedTabs : [gBrowser.selectedTab]
  ).filter(canSnooze);
  if (!tabs.length) {
    return;
  }
  if (snoozeMenu?.state === "open") {
    snoozeMenu.hidePopup();
    return;
  }
  openSnoozeMenu({ tabs }, gBrowser.selectedTab);
}

/** Opens the Library on Snoozed (the "Show Snoozed Tabs" shortcut). */
function showSnoozedTabs() {
  const Library = customElements.get("zen-library");
  const library = document.querySelector("zen-library");
  if (
    Library?.toggle &&
    library?.zenLibrarySections?.[SECTION_ID] &&
    Services.prefs.getBoolPref("zen.library.enabled", true)
  ) {
    Library.toggle(SECTION_ID);
    return;
  }
  // No Library: list them in the History menu's popup instead.
  const menu = document.getElementById("zen-tab-snooze-history-menu");
  menu?.closest("menu#history-menu")?.openMenu?.(true);
}

// --- Commands, keys and menus ------------------------------------------------

/** The two shortcuts: snooze (Alt+Shift+S) and show snoozed tabs (none by default). */
function setupCommandsAndKeys() {
  const commands = el("commandset", { id: "zen-tab-snooze-commandset" }, [
    el("command", { id: "cmd_zenTabSnooze", oncommand: () => snoozeSelectedTabs() }),
    el("command", { id: "cmd_zenTabSnoozeShow", oncommand: () => showSnoozedTabs() }),
  ]);
  // Keysets are picked up when they are added to the document, which is also
  // when about:keyboard customizations (CustomKeys) are applied to them.
  const keys = el("keyset", { id: "zen-tab-snooze-keyset" }, [
    el("key", {
      id: "zen-tab-snooze-key",
      key: "S",
      modifiers: "alt,shift",
      command: "cmd_zenTabSnooze",
    }),
    el("key", { id: "zen-tab-snooze-show-key", command: "cmd_zenTabSnoozeShow" }),
  ]);
  document.body.append(commands, keys);
}

/** File > Snooze Tab, and History > Snoozed Tabs with the list. */
function setupMenubar() {
  // Menu bar items carrying a key are what about:keyboard lists, so these
  // make both shortcuts customizable there.
  const fileClose = document.getElementById("menu_close");
  if (fileClose) {
    fileClose.after(
      el("menuitem", {
        id: "zen-tab-snooze-file-item",
        "data-l10n-id": "zen-tab-snooze-menubar-snooze",
        key: "zen-tab-snooze-key",
        command: "cmd_zenTabSnooze",
      })
    );
  }
  const historyPopup = document.getElementById("historyMenuPopup");
  if (!historyPopup) {
    return;
  }
  const popup = el("menupopup", { id: "zen-tab-snooze-history-popup" });
  const menu = el(
    "menu",
    { id: "zen-tab-snooze-history-menu", "data-l10n-id": "zen-tab-snooze-menubar-list" },
    [popup]
  );
  const anchor = document.getElementById("menu_showAllHistory")?.nextElementSibling;
  if (anchor?.localName === "menuseparator") {
    anchor.after(menu);
  } else {
    historyPopup.append(menu);
  }
  // The show item has to exist up front for about:keyboard to find it.
  const showItem = el("menuitem", {
    id: "zen-tab-snooze-history-show",
    "data-l10n-id": "zen-tab-snooze-menubar-show",
    key: "zen-tab-snooze-show-key",
    command: "cmd_zenTabSnoozeShow",
  });
  popup.append(showItem);
  popup.addEventListener("popupshowing", event => {
    if (event.target !== popup) {
      return;
    }
    popup.replaceChildren(showItem, el("menuseparator"));
    if (!TabSnooze.entries.length) {
      popup.append(
        el("menuitem", { "data-l10n-id": "zen-tab-snooze-menubar-empty", disabled: true })
      );
    }
    for (const entry of TabSnooze.entries) {
      const item = el("menuitem", {
        class: "menuitem-iconic",
        label: entry.title || entry.url,
        acceltext: hintText(entry.wakeAt),
        image: safeIconUrl(entry.icon, entry.url),
      });
      item.addEventListener("command", () => TabSnooze.wake([entry.id], { window, select: true }));
      popup.append(item);
    }
  });
}

/** Tab context menu > Snooze Tab, right after "Unload Tab". */
function setupTabContextMenu() {
  const contextMenu = document.getElementById("tabContextMenu");
  if (!contextMenu) {
    return;
  }
  const popup = el("menupopup", { id: "zen-tab-snooze-context-popup" });
  const menu = el(
    "menu",
    {
      id: "zen-tab-snooze-context",
      "data-l10n-id": "zen-tab-snooze-context-menu",
      "data-l10n-args": JSON.stringify({ tabCount: 1 }),
    },
    [popup]
  );
  const anchor = document.getElementById("context_unloadTab");
  if (anchor?.parentNode === contextMenu) {
    anchor.after(menu);
  } else {
    contextMenu.append(menu);
  }

  const contextTabs = () => {
    const tabs = window.TabContextMenu?.contextTabs ?? [
      window.TabContextMenu?.contextTab ?? gBrowser.selectedTab,
    ];
    return tabs.filter(canSnooze);
  };

  contextMenu.addEventListener("popupshowing", event => {
    if (event.target !== contextMenu) {
      return;
    }
    const tabs = contextTabs();
    menu.hidden = !tabs.length;
    document.l10n.setAttributes(menu, "zen-tab-snooze-context-menu", {
      tabCount: tabs.length || 1,
    });
  });

  popup.addEventListener("popupshowing", event => {
    if (event.target !== popup) {
      return;
    }
    const tabs = contextTabs();
    fillSnoozeMenu(
      popup,
      wakeAt => snoozeTabs(tabs, wakeAt),
      () => customPanel.open({ tabs }, window.TabContextMenu?.contextTab)
    );
  });
}

// --- The Library section -----------------------------------------------------

/**
 * Adds the Snoozed section to Zen's Library. Built on Zen's own section
 * class, so it has the same search box, filters and row styles.
 */
async function setupLibrarySection() {
  let html, repeat, ZenLibrarySearchSection;
  try {
    ({ html, repeat } = await import("chrome://global/content/vendor/lit.all.mjs"));
    ({ ZenLibrarySearchSection } =
      await import("moz-src:///zen/library/sections/ZenLibrarySearchSection.mjs"));
  } catch (e) {
    console.warn("Zen Tab Snooze: this Zen has no Library to add a section to", e);
    return;
  }

  // One group per calendar day; overdue ones count as today.
  const groupOf = ts => `d${Math.max(0, daysFromToday(ts))}`;

  class ZenTabSnoozeLibrarySection extends ZenLibrarySearchSection {
    static id = SECTION_ID;
    static label = "zen-tab-snooze-library-title";

    static render(library) {
      return html`
        <zen-tab-snooze-library-section
          class="zen-library-section"
          data-section=${SECTION_ID}
          .library=${library}
        ></zen-tab-snooze-library-section>
      `;
    }

    static get tabMenu() {
      return TabSnooze.entries.length
        ? [
            {
              l10nId: "zen-tab-snooze-library-wake-all",
              command: () =>
                TabSnooze.wake(
                  TabSnooze.entries.map(entry => entry.id),
                  { window }
                ),
            },
          ]
        : [];
    }

    #observer = { observe: () => this.requestUpdate() };
    #ticker = null;
    #menu = null;
    #menuEntry = null;
    #menuRow = null;

    connectedCallback() {
      super.connectedCallback();
      Services.obs.addObserver(this.#observer, TabSnooze.changedTopic);
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      Services.obs.removeObserver(this.#observer, TabSnooze.changedTopic);
      clearInterval(this.#ticker);
      this.#menu?.remove();
      this.#menu = null;
    }

    #startTicker() {
      Services.prefs.setBoolPref(PREF + "library-active", true);
      this.requestUpdate();
      clearInterval(this.#ticker);
      // Keeps "in 5 min" and the day headings current.
      this.#ticker = setInterval(() => this.requestUpdate(), 30_000);
    }

    onShown() {
      super.onShown?.();
      this.#startTicker();
    }

    onLibraryOpened() {
      super.onLibraryOpened?.();
      this.#startTicker();
    }

    onLibraryClosing() {
      super.onLibraryClosing?.();
      clearInterval(this.#ticker);
    }

    onHidden() {
      super.onHidden?.();
      Services.prefs.clearUserPref(PREF + "library-active");
      clearInterval(this.#ticker);
    }

    get searchPlaceholderL10nId() {
      return "zen-tab-snooze-library-search";
    }

    get filterTitleL10nId() {
      return "zen-tab-snooze-library-filter-title";
    }

    get filterGroups() {
      const list = spaces();
      if (list.length < 2) {
        return [];
      }
      return [
        {
          id: "space",
          titleL10nId: "zen-tab-snooze-library-filter-space",
          options: list.map(space => ({
            id: space.uuid,
            label: `${space.icon && !space.icon.includes("/") ? `${space.icon} ` : ""}${space.name}`,
          })),
        },
      ];
    }

    #entries(list) {
      const query = this.searchQuery.toLowerCase();
      const spaceFilter = list
        .filter(space => this.isFilterActive("space", space.uuid))
        .map(space => space.uuid);
      return TabSnooze.entries.filter(
        entry =>
          (!query || `${entry.title ?? ""} ${entry.url}`.toLowerCase().includes(query)) &&
          (!spaceFilter.length || spaceFilter.includes(entry.workspaceId))
      );
    }

    // Actions

    #wake(entry, { background = false } = {}) {
      TabSnooze.wake([entry.id], { window, select: !background, keepLibraryOpen: background });
    }

    #reschedule(entry, anchor) {
      openSnoozeMenu({ entryIds: [entry.id] }, anchor);
    }

    async #remove(entry) {
      const [removed] = await TabSnooze.remove([entry.id]).catch(() => {
        saveFailed();
        return [];
      });
      if (!removed) {
        return;
      }
      toast("zen-tab-snooze-toast-removed", {
        timeout: 4000,
        button: { id: "zen-tab-snooze-toast-undo-remove", command: () => TabSnooze.add([removed]) },
      });
    }

    #copy(entry) {
      Cc["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Ci.nsIClipboardHelper)
        .copyString(entry.url);
    }

    // Context menu

    #buildMenu() {
      const menu = el("menupopup", { class: "zen-tab-snooze-row-menu" }, [
        el("menuitem", { "data-action": "wake", "data-l10n-id": "zen-tab-snooze-row-menu-wake" }),
        el("menuitem", {
          "data-action": "background",
          "data-l10n-id": "zen-tab-snooze-row-menu-wake-background",
        }),
        el("menuitem", {
          "data-action": "reschedule",
          "data-l10n-id": "zen-tab-snooze-row-menu-reschedule",
        }),
        el("menuseparator"),
        el("menuitem", { "data-action": "copy", "data-l10n-id": "zen-tab-snooze-row-menu-copy" }),
        el("menuseparator"),
        el("menuitem", {
          "data-action": "remove",
          "data-l10n-id": "zen-tab-snooze-row-menu-remove",
        }),
      ]);
      menu.addEventListener("command", event => {
        const entry = this.#menuEntry;
        const row = this.#menuRow;
        if (!entry) {
          return;
        }
        switch (event.target.dataset.action) {
          case "wake":
            this.#wake(entry);
            break;
          case "background":
            this.#wake(entry, { background: true });
            break;
          case "reschedule":
            this.#reschedule(
              entry,
              row?.querySelector('[data-l10n-id="zen-tab-snooze-row-reschedule"]') ?? row
            );
            break;
          case "copy":
            this.#copy(entry);
            break;
          case "remove":
            this.#remove(entry);
            break;
        }
      });
      menu.addEventListener("popuphidden", () => {
        this.#menuRow?.removeAttribute("menu-open");
        this.#menuRow = null;
        this.#menuEntry = null;
      });
      document.getElementById("mainPopupSet").appendChild(menu);
      return menu;
    }

    #openMenu(entry, row, event) {
      this.#menu ??= this.#buildMenu();
      this.#menuRow?.removeAttribute("menu-open");
      this.#menuEntry = entry;
      this.#menuRow = row;
      row.setAttribute("menu-open", "true");
      if (event.screenX || event.screenY) {
        this.#menu.openPopupAtScreen(event.screenX, event.screenY, true, event);
      } else {
        // Opened from the keyboard: there is no pointer position to use.
        this.#menu.openPopup(row, { position: "after_start" });
      }
    }

    #onDragStart(event, entry) {
      const { dataTransfer } = event;
      dataTransfer.setData("text/x-moz-url", `${entry.url}\n${entry.title || entry.url}`);
      dataTransfer.setData("text/uri-list", entry.url);
      dataTransfer.setData("text/plain", entry.url);
      dataTransfer.effectAllowed = "copyLink";
    }

    // Rendering

    #rowAction(name, icon, run) {
      return html`
        <toolbarbutton
          class="toolbarbutton-1"
          data-l10n-id=${`zen-tab-snooze-row-${name}`}
          @click=${event => {
            event.stopPropagation();
            run(event.currentTarget);
          }}
        >
          <img class="toolbarbutton-icon" src=${`${ZEN_ICONS}${icon}.svg`} alt="" />
        </toolbarbutton>
      `;
    }

    #renderEntry(entry, space) {
      const spaceIcon = space?.icon && !space.icon.includes("/") ? `${space.icon} ` : "";
      const due = entry.wakeAt !== null && entry.wakeAt <= Date.now();
      const sep = html`<span class="zen-tab-snooze-sep">·</span>`;
      return html`
        <div
          class="zen-library-row zen-tab-snooze-row"
          draggable="true"
          tabindex="0"
          role="button"
          aria-label=${entry.title || entry.url}
          title=${entry.title || entry.url}
          @click=${() => this.#wake(entry)}
          @keydown=${event => {
            if (event.target !== event.currentTarget) {
              return;
            }
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              this.#wake(entry, { background: event.altKey });
            } else if (event.key === "Delete" || event.key === "Backspace") {
              event.preventDefault();
              this.#remove(entry);
            }
          }}
          @auxclick=${event => {
            if (event.button === 1) {
              event.preventDefault();
              this.#wake(entry, { background: true });
            }
          }}
          @dragstart=${event => this.#onDragStart(event, entry)}
          @contextmenu=${event => {
            event.preventDefault();
            this.#openMenu(entry, event.currentTarget, event);
          }}
        >
          <div class="zen-tab-snooze-row-icon">
            <img
              class="zen-library-row-icon"
              src=${safeIconUrl(entry.icon, entry.url)}
              decoding="async"
              alt=""
              @error=${event => {
                const fallback = `${ZEN_ICONS}selectable/globe.svg`;
                if (event.target.src !== fallback) {
                  event.target.src = fallback;
                }
              }}
            />
            ${entry.pinned ? html`<span class="zen-tab-snooze-row-pin"></span>` : ""}
          </div>
          <div class="zen-library-row-text">
            <span class="zen-library-row-title">${entry.title || entry.url}</span>
            <span class="zen-library-row-subtitle">
              ${
                entry.wakeAt === null
                  ? ""
                  : html`<span class="zen-tab-snooze-when" ?due=${due}
                        >${fmt.time.format(entry.wakeAt)}</span
                      >${sep}`
              }
              <span class="zen-tab-snooze-host">${hostOf(entry.url)}</span>
              ${entry.wakeAt === null ? "" : html`<span class="zen-tab-snooze-countdown">${countdownText(entry.wakeAt)}</span>`}
              ${space ? html`${sep}<span class="zen-tab-snooze-space">${spaceIcon}${space.name}</span>` : ""}
            </span>
          </div>
          <div class="zen-library-row-actions">
            ${this.#rowAction("remove", "trash", () => this.#remove(entry))}
            ${this.#rowAction("reschedule", "selectable/time", anchor => this.#reschedule(entry, anchor))}
            ${this.#rowAction("wake", "u-turn-to-left", () => this.#wake(entry))}
          </div>
        </div>
      `;
    }

    #renderEmpty() {
      return html`
        <div
          class="zen-library-empty"
          data-l10n-id=${TabSnooze.entries.length ? "zen-tab-snooze-library-no-results" : "zen-tab-snooze-library-empty"}
        ></div>
      `;
    }

    renderItems() {
      const list = spaces();
      const byId = new Map(list.map(space => [space.uuid, space]));
      const entries = this.#entries(list);
      if (!entries.length) {
        return this.#renderEmpty();
      }
      const groups = new Map();
      for (const entry of entries) {
        const key = entry.wakeAt === null ? "never" : groupOf(entry.wakeAt);
        if (!groups.has(key)) {
          // Overdue tabs (about to wake) are listed under today.
          const title =
            entry.wakeAt === null ? null : capitalize(dayText(Math.max(entry.wakeAt, Date.now())));
          groups.set(key, { title, entries: [] });
        }
        groups.get(key).entries.push(entry);
      }
      return repeat(
        [...groups],
        ([key]) => key,
        ([, group]) => html`
          <div class="zen-library-group">
            ${
              group.title === null
                ? html`<h3 data-l10n-id="zen-tab-snooze-library-indefinitely"></h3>`
                : html`<h3>${group.title}</h3>`
            }
            ${repeat(
              group.entries,
              entry => entry.id,
              entry => this.#renderEntry(entry, byId.size > 1 && byId.get(entry.workspaceId))
            )}
          </div>
        `
      );
    }
  }

  customElements.define("zen-tab-snooze-library-section", ZenTabSnoozeLibrarySection);

  const addSection = library => {
    if (!library.zenLibrarySections || library.zenLibrarySections[SECTION_ID]) {
      return;
    }
    // The rail follows the object's key order: put Snoozed just above History.
    const sections = {};
    for (const [id, Section] of Object.entries(library.zenLibrarySections)) {
      if (id === "history") {
        sections[SECTION_ID] = ZenTabSnoozeLibrarySection;
      }
      sections[id] = Section;
    }
    sections[SECTION_ID] ??= ZenTabSnoozeLibrarySection;
    library.zenLibrarySections = sections;
    // Zen overwrites unknown section ids with "history" before Sine loads.
    const lastTab = Services.prefs.getStringPref("zen.library.last-tab", "");
    const hidden = Services.prefs.getStringPref("zen.library.hidden-tabs", "").split(",");
    if (
      !hidden.includes(SECTION_ID) &&
      (lastTab === SECTION_ID || (lastTab === "history" && pref.bool("library-active", false)))
    ) {
      library.activeTab = SECTION_ID;
    }
    library.requestUpdate();
  };

  await customElements.whenDefined("zen-library");
  const library = document.querySelector("zen-library");
  if (library) {
    addSection(library);
    return;
  }
  const observer = new MutationObserver(() => {
    const found = document.querySelector("zen-library");
    if (found) {
      observer.disconnect();
      addSection(found);
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

// --- Start -------------------------------------------------------------------

/** The stylesheet for everything above, once per window. */
function loadStyles() {
  const uri = Services.io.newURI(`${RES}zen-tab-snooze.css`);
  if (!window.windowUtils.isSheetRegistered?.(uri, window.windowUtils.AUTHOR_SHEET)) {
    window.windowUtils.loadSheet(uri, window.windowUtils.AUTHOR_SHEET);
  }
}

/** Runs one part of the setup, so a part that breaks on a new Zen doesn't take the rest down. */
function step(name, fn) {
  try {
    const result = fn();
    result?.catch?.(e => console.error(`Zen Tab Snooze: ${name} failed`, e));
  } catch (e) {
    console.error(`Zen Tab Snooze: ${name} failed`, e);
  }
}

/** Sets up this window, then lends it to TabSnooze for waking tabs. */
async function init() {
  document.l10n?.addResourceIds(["zen-tab-snooze.ftl"]);
  step("styles", loadStyles);
  step("library", setupLibrarySection);
  step("keys", setupCommandsAndKeys);
  step("menu bar", setupMenubar);
  step("tab context menu", setupTabContextMenu);

  await TabSnooze.load().catch(() => toast("zen-tab-snooze-toast-load-failed", { timeout: 4000 }));
  await Promise.all([
    SessionStore.promiseAllWindowsRestored,
    window.gZenWorkspaces?.promiseInitialized,
  ]).catch(console.error);
  if (window.closed) {
    return;
  }
  TabSnooze.registerWindow(window, wakeEntries);
  window.addEventListener("unload", () => TabSnooze.unregisterWindow(window), { once: true });
  TabSnooze.startupDone();
}

// Never expose the shared list or commands in a private window.
if (!isPrivate) {
  // For the Browser Console and tools/test.js.
  window.gZenTabSnooze = {
    snoozeTabs,
    snoozeSelectedTabs,
    showSnoozedTabs,
    presets,
    panel: customPanel,
    openSnoozeMenu,
    store: TabSnooze,
  };

  if (gBrowserInit.delayedStartupFinished) {
    init();
  } else {
    const cleanup = () => Services.obs.removeObserver(observer, "browser-delayed-startup-finished");
    const observer = subject => {
      if (subject !== window) {
        return;
      }
      window.removeEventListener("unload", cleanup);
      cleanup();
      init();
    };
    Services.obs.addObserver(observer, "browser-delayed-startup-finished");
    window.addEventListener("unload", cleanup, { once: true });
  }
}
