<p align="center">
  <img src="./assets/icon.svg" width="88" height="88" alt="Zen Tab Snooze logo" />
</p>

<h1 align="center">Zen Tab Snooze</h1>

<p align="center">
  <strong>Snooze tabs in Zen Browser.</strong><br />
  Hide a tab for a while and get it back later, right where it was.
</p>

<p align="center">
  <a href="#installation"><strong>Install</strong></a> ·
  <a href="#settings">Settings</a> ·
  <a href="LICENSE">License</a>
</p>

<a href="./assets/screenshot.png">
  <img src="./assets/screenshot.png" width="100%" alt="Zen with the Snoozed section of the Library open, and the snooze menu" />
</a>

Right-click a tab and choose **Snooze Tab**, or press Alt+Shift+S. The tab closes and comes back on its own in the same space when the time is up.

- **Presets** for 1 hour, 3 hours, tomorrow, next week or indefinitely, or a custom time.
- **Library section** to see, reschedule, wake or remove snoozed tabs.
- **Survives restarts.**
- **Essentials stay put**: a copy is snoozed and comes back as a normal tab.

> [!NOTE]
> Built for Zen 1.24 and should work with newer versions. Needs [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) (or [Sine](https://github.com/CosmoCreeper/Sine), which ships it) in your Zen profile.

## Installation

Quit Zen and run:

```bash
curl -fsSL https://raw.githubusercontent.com/j-gaertig/tab-snooze-zen/main/install.sh | bash
```

Then start Zen. The shortcut can be changed in `about:keyboard`.

Options go after `bash -s --`, for example a specific profile folder or removing it again:

```bash
curl -fsSL https://raw.githubusercontent.com/j-gaertig/tab-snooze-zen/main/install.sh | bash -s -- --profile <dir>
curl -fsSL https://raw.githubusercontent.com/j-gaertig/tab-snooze-zen/main/install.sh | bash -s -- --uninstall
```

From a clone, `./install.sh` works the same.

## Settings

Optional, in `about:config`:

| Preference | Default | |
| --- | --- | --- |
| `zen.tab-snooze.presets` | `1h,3h,tomorrow,nextweek,indefinitely` | Menu entries. Also `evening`, `weekend` and durations like `30m` or `2d`. |
| `zen.tab-snooze.morning-hour` | `9` | When "tomorrow" and "next week" wake. |
| `zen.tab-snooze.evening-hour` | `18` | When "this evening" wakes. |
| `zen.tab-snooze.system-notification` | `true` | Notify through the system when Zen isn't focused. |
| `zen.tab-snooze.select-on-wake` | `false` | Switch to a tab when it comes back. |

## License

MIT, see [LICENSE](LICENSE).
