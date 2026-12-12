// End-to-end checks for Zen Tab Snooze, run in a live test Zen:
//   python3 tools/mn.py jsfile tools/test.js
// Wrapped in an async function so it also parses as a plain script.
return (async () => {
  if (!Services.prefs.getBoolPref("zen.tab-snooze.test-profile", false)) {
    throw new Error("Only run these tests in the disposable tools/run-test-zen.sh profile.");
  }
  const S = window.gZenTabSnooze;
  const store = S.store;
  const ZW = gZenWorkspaces;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const results = [];
  window.__ztsLog = results;
  const check = (name, ok, detail = "") => {
    const line = `${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`;
    results.push(line);
    dump(`ZTS ${line}\n`);
  };
  const allTabs = () => [...document.querySelectorAll(".tabbrowser-tab")];
  const toastButton = id => document.getElementById(id);
  const fire = el => el.dispatchEvent(new CustomEvent("command", { bubbles: true }));
  const open = async (url, opts = {}) => {
    const tab = gBrowser.addTrustedTab(url, { inBackground: false, ...opts });
    gBrowser.selectedTab = tab;
    await sleep(1200);
    return tab;
  };
  const byUrl = part => store.entries.find(e => e.url.includes(part));
  const tabByUrl = part =>
    allTabs().find(
      t =>
        (t.linkedBrowser?.currentURI?.spec || "").includes(part) || (t.label || "").includes(part)
    );

  // Clean slate.
  await store.remove(store.entries.map(e => e.id));
  let spaces = ZW.getWorkspaces();
  if (spaces.length < 2) {
    await ZW.createAndSaveWorkspace("Work", "💼");
    await sleep(1000);
    spaces = ZW.getWorkspaces();
  }
  const [A, B] = spaces;
  await ZW.changeWorkspace(A);
  await sleep(600);

  // A preset may coincide with tomorrow, even when "tomorrow" isn't configured.
  const pref = "zen.tab-snooze.presets";
  const original = Services.prefs.getStringPref(pref, "");
  try {
    Services.prefs.setStringPref(pref, "nextweek");
    const week = Array.from({ length: 7 }, (_, i) => new Date(2026, 11, i + 1, 12));
    check(
      "standalone next week is available every day",
      week.every(d => S.presets(d).length === 1)
    );
    Services.prefs.setStringPref(pref, "0m,1h,60m,99999999999999999999w,invalid");
    check("invalid and duplicate presets are skipped", S.presets().length === 1);
  } finally {
    if (original) {
      Services.prefs.setStringPref(pref, original);
    } else {
      Services.prefs.clearUserPref(pref);
    }
  }

  // 1. Snooze one tab with a preset.
  const t1 = await open("https://example.com/?t1");
  const preset = S.presets()[0];
  await S.snoozeTabs([t1], preset.wakeAt);
  await sleep(600);
  const e1 = byUrl("?t1");
  check("snooze stores the tab", !!e1 && e1.wakeAt === preset.wakeAt && e1.workspaceId === A.uuid);
  check("snooze closes the tab", !t1.isConnected);
  const undo = toastButton("zen-tab-snooze-toast-undo");
  check(
    "toast has a localized text action, not an icon",
    !!undo?.label &&
      undo.querySelector(".button-text").getBoundingClientRect().width > 0 &&
      !undo.querySelector(".button-icon").getBoundingClientRect().width
  );
  const file = await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, "zen-tab-snooze.json"));
  check(
    "saved to disk",
    file.entries.some(e => e.id === e1?.id)
  );

  // 2. Undo from the toast.
  fire(undo);
  await sleep(1200);
  check(
    "undo brings it back and selects it",
    !byUrl("?t1") &&
      (gBrowser.selectedTab.linkedBrowser.currentURI.spec.includes("?t1") ||
        gBrowser.selectedTab.label.includes("Example"))
  );

  // 3. Snooze several tabs at once.
  const background = await open("about:preferences#general");
  const foreground = await open("about:support");
  const t2 = await open("https://example.org/?t2");
  const t3 = await open("https://example.net/?t3");
  gBrowser.selectedTab = t2;
  gBrowser.addToMultiSelectedTabs(t3);
  const when = Date.now() + 3 * 3600e3;
  await S.snoozeTabs(gBrowser.selectedTabs, when);
  await sleep(600);
  check(
    "multi-select snoozes all",
    byUrl("?t2")?.wakeAt === when &&
      byUrl("?t3")?.wakeAt === when &&
      !t2.isConnected &&
      !t3.isConnected
  );
  gBrowser.selectedTab = foreground;
  await S.snoozeTabs([background, foreground], null);
  await sleep(700);
  const undoIndefinite = toastButton("zen-tab-snooze-toast-undo-indefinitely");
  const earlier = toastButton("zen-tab-snooze-toast-undo");
  check(
    "different toast actions do not overlap",
    earlier &&
      undoIndefinite &&
      earlier.getBoundingClientRect().bottom < undoIndefinite.getBoundingClientRect().top
  );
  fire(undoIndefinite);
  await sleep(900);
  check(
    "multi-tab undo selects the originally active tab",
    gBrowser.selectedBrowser.currentURI.spec === "about:support"
  );
  for (const tab of [tabByUrl("about:preferences#general"), tabByUrl("about:support")]) {
    if (tab) {
      gBrowser.removeTab(tab, { skipSessionStore: true });
    }
  }

  // 3b. Two snoozes of the same tab at once save it only once.
  const tdup = await open("https://example.org/?t5dup");
  await Promise.all([
    S.snoozeTabs([tdup], Date.now() + 3600e3),
    S.snoozeTabs([tdup], Date.now() + 7200e3),
  ]);
  await sleep(600);
  check(
    "double snooze saves the tab once",
    store.entries.filter(e => e.url.includes("?t5dup")).length === 1
  );
  await store.remove(store.entries.filter(e => e.url.includes("?t5dup")).map(e => e.id));

  await ZW.changeWorkspace(B);
  await sleep(600);
  await store.wake([byUrl("?t2").id], { window, select: true });
  await sleep(1200);
  check(
    "woken tab carries its snooze id",
    !!SessionStore.getCustomTabValue(gBrowser.selectedTab, store.tabValueKey)
  );
  check(
    "wake now switches to its space and selects",
    ZW.activeWorkspace === A.uuid &&
      gBrowser.selectedTab.linkedBrowser.currentURI.spec.includes("?t2")
  );

  // 5. Timer wake in another space: no switch, toast with a show button.
  await ZW.changeWorkspace(B);
  await sleep(600);
  const t4 = await open("https://example.com/?t4");
  const t6 = await open("https://example.com/?t6");
  await S.snoozeTabs([t4, t6], Date.now() + 2500);
  await ZW.changeWorkspace(A);
  await sleep(600);
  const selectedBefore = gBrowser.selectedTab;
  await sleep(3500);
  const t4b = tabByUrl("?t4");
  check("timer wakes the tab", !!t4b && !byUrl("?t4"));
  check(
    "timer wake keeps you where you are",
    ZW.activeWorkspace === A.uuid && gBrowser.selectedTab === selectedBefore
  );
  check("woken tab is back in its own space", t4b?.getAttribute("zen-workspace-id") === B.uuid);
  check("woken tab is marked", t4b?.hasAttribute("zen-tab-snooze-woke"));
  const alarm = tab => tab.querySelector(".zts-wake-alarm");
  check("only returned tabs have a labeled alarm", alarm(t4b)?.title && !alarm(selectedBefore));
  const show = toastButton("zen-tab-snooze-toast-show");
  check("woke toast has a show button", !!show);
  if (show) {
    fire(show);
    await sleep(1200);
    check(
      "show switches to it",
      ZW.activeWorkspace === B.uuid &&
        gBrowser.selectedTab === t4b &&
        !t4b.hasAttribute("zen-tab-snooze-woke")
    );
    check("selecting the tab clears the alarm", !alarm(t4b));
  }
  const other = tabByUrl("?t6");
  const button = alarm(other);
  const beforeDismiss = gBrowser.selectedTab;
  button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  button.click();
  check(
    "dismissing the alarm clears both markers without selecting or closing the tab",
    gBrowser.selectedTab === beforeDismiss &&
      other.isConnected &&
      !other.closing &&
      !alarm(other) &&
      !other.hasAttribute("zen-tab-snooze-woke")
  );
  await ZW.changeWorkspace(A);
  await sleep(600);

  // 6. Reschedule and remove from the store.
  const e3 = byUrl("?t3");
  const later = Date.now() + 2 * 86400e3;
  await store.reschedule([e3.id], later);
  check("reschedule", byUrl("?t3").wakeAt === later);

  // 6b. Duration in the panel.
  const td = await open("https://example.com/?dur");
  S.panel.open({ tabs: [td] }, td, { mode: "duration" });
  await sleep(500);
  const sizeDuration = S.panel.panel.getBoundingClientRect();
  S.panel.setMode("date");
  await sleep(200);
  const sizeDate = S.panel.panel.getBoundingClientRect();
  check(
    "panel keeps its size between modes",
    sizeDuration.width === sizeDate.width && sizeDuration.height === sizeDate.height,
    `${sizeDuration.width}x${sizeDuration.height} vs ${sizeDate.width}x${sizeDate.height}`
  );
  S.panel.$(".zts-time").value = "";
  S.panel.updateSummary();
  check(
    "missing time is not reported as a past date",
    S.panel.$(".zts-confirm").disabled &&
      S.panel.$(".zts-summary").dataset.l10nId === "zen-tab-snooze-panel-invalid-time"
  );
  S.panel.toggleCalendar();
  await sleep(250);
  const calendar = S.panel.calendar;
  const month = S.panel.view.getMonth();
  calendar.querySelector('[data-dir="1"]').click();
  check(
    "next month has complete weeks",
    S.panel.view.getMonth() === (month + 1) % 12 &&
      calendar.querySelectorAll(".zts-cal-day").length % 7 === 0
  );
  calendar.querySelector(".zts-cal-day:not([other-month])").click();
  S.panel.setTime(15, 37);
  S.panel.toggleClock();
  await sleep(300);
  const minutes = S.panel.clock.querySelector('[data-part="minutes"]');
  check(
    "clock includes the exact minute when editing",
    minutes.querySelector('[aria-pressed="true"]')?.textContent === "37" &&
      minutes.querySelectorAll("button:not([hidden])").length === 13
  );
  minutes.querySelector('[data-value="30"]').click();
  check(
    "calendar and clock set the chosen date and time",
    new Date(S.panel.wakeAt()).getDate() === 1 &&
      S.panel.$(".zts-time").value === "15:30" &&
      !S.panel.$(".zts-confirm").disabled
  );
  S.panel.setMode("duration");
  S.panel.$(".zts-amount").value = "0";
  S.panel.updateSummary();
  check(
    "zero duration cannot be confirmed",
    S.panel.$(".zts-confirm").disabled &&
      S.panel.$(".zts-summary").dataset.l10nId === "zen-tab-snooze-panel-invalid-duration"
  );
  S.panel.$(".zts-amount").value = "999";
  S.panel.unit = "w";
  S.panel.updateSummary();
  await sleep(150);
  const summary = S.panel.$(".zts-summary");
  check(
    "long summaries are readable",
    summary.scrollWidth <= summary.clientWidth &&
      summary.getBoundingClientRect().bottom < S.panel.panel.getBoundingClientRect().bottom
  );
  S.panel.$(".zts-amount").value = "45";
  S.panel.unit = "m";
  const before = Date.now();
  S.panel.confirm();
  await sleep(1000);
  const ed = byUrl("?dur");
  check(
    "duration snooze",
    !!ed && Math.abs(ed.wakeAt - (before + 45 * 60e3)) < 5000,
    ed && new Date(ed.wakeAt).toTimeString()
  );
  await store.remove([ed?.id].filter(Boolean));
  S.panel.open({ entryIds: [e3.id] }, gBrowser.selectedTab);
  await sleep(350);
  check(
    "reschedule starts at the saved time, not the previous duration",
    S.panel.mode === "date" && Math.abs(S.panel.wakeAt() - later) < 60000
  );
  S.panel.panel.hidePopup();

  // 7. Library section.
  customElements.get("zen-library").toggle("snoozed");
  await sleep(1200);
  const section = document.querySelector("zen-tab-snooze-library-section");
  const rows = () => [...(section?.querySelectorAll(".zen-tab-snooze-row") ?? [])];
  check(
    "library lists snoozed tabs",
    rows().length === store.entries.length,
    `${rows().length} rows / ${store.entries.length}`
  );
  const search = section.querySelector('input[type="search"]');
  search.value = "no such result";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(350);
  await section.updateComplete;
  check(
    "library search filters",
    rows().length === 0 && !!section.querySelector(".zen-library-empty")
  );
  search.value = "";
  search.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(350);
  await section.updateComplete;
  check("clearing search restores results", rows().length === 1);
  const first = rows()[0];
  first.setAttribute("menu-open", "true");
  const countdown = first.querySelector(".zen-tab-snooze-countdown");
  check(
    "countdown fits next to the row actions",
    countdown.clientWidth > 0 && countdown.scrollWidth <= countdown.clientWidth
  );
  first.removeAttribute("menu-open");
  rows()[0]?.querySelector('[data-l10n-id="zen-tab-snooze-row-remove"]')?.click();
  await sleep(600);
  check("remove from library", store.entries.length === rows().length && !byUrl("?t3"));
  const undoRemove = toastButton("zen-tab-snooze-toast-undo-remove");
  fire(undoRemove);
  await sleep(600);
  check("undo remove", !!byUrl("?t3"));
  rows()[0]?.click();
  await sleep(1500);
  check(
    "clicking a row wakes it",
    !byUrl("?t3") && gBrowser.selectedTab.linkedBrowser.currentURI.spec.includes("?t3")
  );
  customElements.get("zen-library").animateProgress(0);
  await sleep(800);

  // 8. Pinned tab and essential.
  const tp = await open("https://example.com/?pinned");
  gBrowser.pinTab(tp);
  await sleep(500);
  await S.snoozeTabs([tp], Date.now() + 3600e3);
  await sleep(500);
  await store.wake([byUrl("?pinned").id], { window });
  await sleep(1200);
  const tpb = tabByUrl("?pinned");
  check(
    "pinned tab comes back pinned",
    !!tpb?.pinned && tpb.getAttribute("zen-workspace-id") === A.uuid
  );

  const te = await open("https://example.org/?essential");
  gZenPinnedTabManager.addToEssentials(te);
  await sleep(600);
  await S.snoozeTabs([te], Date.now() + 3600e3);
  await sleep(500);
  check("essential stays where it is", te.isConnected && te.hasAttribute("zen-essential"));
  check("a copy of the essential is snoozed", byUrl("?essential")?.copy === true);
  await store.wake([byUrl("?essential").id], { window });
  await sleep(1200);
  const copies = allTabs().filter(
    t =>
      (t.linkedBrowser?.currentURI?.spec || "").includes("?essential") &&
      !t.hasAttribute("zen-essential")
  );
  check(
    "the copy comes back as a normal tab",
    copies.length === 1 &&
      !copies[0].pinned &&
      copies[0].getAttribute("zen-workspace-id") === A.uuid
  );

  // 8b. Indefinitely.
  const ti = await open("https://example.net/?never");
  await S.snoozeTabs([ti], null);
  await sleep(500);
  check("indefinite snooze stored", byUrl("?never")?.wakeAt === null && !ti.isConnected);
  await store.checkDue();
  check("indefinite snooze does not wake on its own", !!byUrl("?never"));
  S.showSnoozedTabs();
  await sleep(950);
  const indefinite = document.querySelector(".zen-tab-snooze-row");
  indefinite.setAttribute("menu-open", "true");
  check(
    "indefinite rows keep the host when actions are visible",
    indefinite.querySelector(".zen-tab-snooze-host").getBoundingClientRect().width > 0
  );
  customElements.get("zen-library").animateProgress(0);
  await sleep(500);
  await store.wake([byUrl("?never").id], { window });
  await sleep(800);

  // 9. Context menu.
  const menu = document.getElementById("tabContextMenu");
  const target = await open("https://example.com/?t9");
  const shown = new Promise(r => menu.addEventListener("popupshown", r, { once: true }));
  const rect = target.getBoundingClientRect();
  const [cx, cy] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
  target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: cx,
      clientY: cy,
      screenX: window.mozInnerScreenX + cx,
      screenY: window.mozInnerScreenY + cy,
    })
  );
  await Promise.race([shown, sleep(3000)]);
  const item = document.getElementById("zen-tab-snooze-context");
  check("context menu entry shown", item && !item.hidden && !!item.label, item?.label);
  const sub = document.getElementById("zen-tab-snooze-context-popup");
  const subShown = new Promise(r => sub.addEventListener("popupshown", r, { once: true }));
  item.openMenu(true);
  await Promise.race([subShown, sleep(3000)]);
  check(
    "context submenu has presets",
    sub.querySelectorAll("menuitem").length === S.presets().length + 1,
    [...sub.querySelectorAll("menuitem")]
      .map(m => `${m.label} ${m.getAttribute("acceltext") ?? ""}`)
      .join(" / ")
  );
  menu.hidePopup();
  await sleep(400);

  // 10. about:keyboard knows the shortcut.
  check(
    "hotkey key element",
    document.getElementById("zen-tab-snooze-key")?.getAttribute("modifiers") === "alt,shift"
  );
  check(
    "menu bar item for about:keyboard",
    document.getElementById("zen-tab-snooze-file-item")?.getAttribute("key") ===
      "zen-tab-snooze-key"
  );

  // 11. Untrusted title and icon URLs are escaped / sanitized in chrome DOM.
  delete window.__ztsXss;
  const xssTitle = '<img src=x onerror="window.__ztsXss=1">';
  const xssId = "zts-test-xss-1";
  const jsUrlId = "zts-test-xss-2";
  await store.add([
    {
      id: xssId,
      url: "https://example.com/?xss",
      title: xssTitle,
      icon: "https://evil.example/tracker.png",
      workspaceId: A.uuid,
      copy: false,
      pinned: false,
      snoozedAt: Date.now(),
      wakeAt: Date.now() + 3600e3,
      state: { entries: [] },
    },
    {
      id: jsUrlId,
      url: "javascript:window.__ztsXss=2",
      title: "js url",
      icon: 'data:image/svg+xml,<svg onload="window.__ztsXss=3">',
      workspaceId: A.uuid,
      copy: false,
      pinned: false,
      snoozedAt: Date.now(),
      wakeAt: Date.now() + 7200e3,
      state: { entries: [] },
    },
  ]);
  customElements.get("zen-library").toggle("snoozed");
  await sleep(1000);
  const secXss = document.querySelector("zen-tab-snooze-library-section");
  const xssRows = [...(secXss?.querySelectorAll(".zen-tab-snooze-row") ?? [])];
  const xssRow = xssRows.find(
    r => r.querySelector(".zen-library-row-title")?.textContent === xssTitle
  );
  const jsRow = xssRows.find(
    r => r.querySelector(".zen-library-row-title")?.textContent === "js url"
  );
  check(
    "malicious title renders as plain text without XSS",
    !!xssRow &&
      xssRow.querySelector(".zen-library-row-title").children.length === 0 &&
      !window.__ztsXss
  );
  check(
    "remote http icon is rejected and falls back to page-icon",
    xssRow?.querySelector(".zen-library-row-icon")?.getAttribute("src") ===
      "page-icon:https://example.com/?xss",
    xssRow?.querySelector(".zen-library-row-icon")?.getAttribute("src")
  );
  check(
    "svg data icon and javascript url fall back to globe icon",
    jsRow?.querySelector(".zen-library-row-icon")?.getAttribute("src") ===
      "chrome://browser/skin/zen-icons/selectable/globe.svg",
    jsRow?.querySelector(".zen-library-row-icon")?.getAttribute("src")
  );
  customElements.get("zen-library").animateProgress(0);
  await sleep(600);
  await store.remove([xssId, jsUrlId]);

  // 12. Fallback history entries use NullPrincipal for http(s) and allowlist about: pages.
  const fbIds = ["zts-test-fb-crash", "zts-test-fb-prefs", "zts-test-fb-http"];
  await store.add([
    {
      id: fbIds[0],
      url: "about:crashparent",
      title: "crash",
      icon: "",
      workspaceId: A.uuid,
      copy: false,
      pinned: false,
      snoozedAt: Date.now(),
      wakeAt: Date.now() + 3600e3,
      state: { entries: [] },
    },
    {
      id: fbIds[1],
      url: "about:preferences#general",
      title: "prefs",
      icon: "",
      workspaceId: A.uuid,
      copy: false,
      pinned: false,
      snoozedAt: Date.now(),
      wakeAt: Date.now() + 3600e3,
      state: { entries: [] },
    },
    {
      id: fbIds[2],
      url: "https://example.com/?fallback",
      title: "http",
      icon: "",
      workspaceId: A.uuid,
      copy: false,
      pinned: false,
      snoozedAt: Date.now(),
      wakeAt: Date.now() + 3600e3,
      state: { entries: [] },
    },
  ]);
  await store.wake(fbIds, { window });
  await sleep(800);
  const fbEntries = id => {
    const tab = allTabs().find(t => SessionStore.getCustomTabValue(t, store.tabValueKey) === id);
    const st = tab ? JSON.parse(SessionStore.getTabState(tab)) : null;
    if (tab) {
      gBrowser.removeTab(tab, { skipSessionStore: true });
    }
    return st?.entries ?? [];
  };
  const crashFb = fbEntries(fbIds[0]);
  const prefsFb = fbEntries(fbIds[1]);
  const httpFb = fbEntries(fbIds[2]);
  check(
    "missing history keeps an unrestorable entry instead of opening a blank tab",
    !!store.get(fbIds[0]) && !crashFb.length
  );
  await store.remove(fbIds);
  check(
    "unlisted about: URL is not given a fallback entry",
    !crashFb.some(e => (e.url || "").includes("crashparent"))
  );
  check(
    "allowlisted about: URL gets a fallback entry",
    prefsFb.some(e => e.url === "about:preferences#general")
  );
  check(
    "http(s) fallback entry uses a non-system principal",
    !!httpFb[0]?.triggeringPrincipal_base64 &&
      httpFb[0].triggeringPrincipal_base64 !== E10SUtils.SERIALIZED_SYSTEMPRINCIPAL
  );

  // Clean up what the test opened.
  for (const tab of allTabs().filter(t =>
    /\?(t\d|pinned|essential|never|dur)/.test(t.linkedBrowser?.currentURI?.spec || "")
  )) {
    if (tab.hasAttribute("zen-essential")) {
      gZenPinnedTabManager.removeEssentials(tab);
    }
    gBrowser.removeTab(tab, { skipSessionStore: true });
  }
  await store.remove(
    store.entries.filter(e => /\?(t\d|pinned|essential|never|dur)/.test(e.url)).map(e => e.id)
  );

  return results;
})();
