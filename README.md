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

> [!IMPORTANT]
> Unlike WebExtensions, `fx-autoconfig` scripts run in Zen's privileged browser chrome context without a sandbox. Inspect the files in `src/` and `install.sh` before installing or updating, and pin to a release tag or commit SHA.

## Installation

### With Sine

In Sine's settings, turn on **Enable installing JS from unofficial sources**, then install from the repository URL (`j-gaertig/tab-snooze-zen`, or a pinned `j-gaertig/tab-snooze-zen/tree/<tag>`) and restart Zen. Sine reads [`theme.json`](theme.json) and loads the script straight from its copy of the repository, so `install.sh` is not needed.

### With fx-autoconfig

Download a release archive from [Releases](https://github.com/j-gaertig/tab-snooze-zen/releases) or clone a pinned release tag (replace `<tag>` with a tag from Releases):

```bash
git clone --branch <tag> --depth 1 https://github.com/j-gaertig/tab-snooze-zen.git
cd tab-snooze-zen
```

Inspect `src/` and `install.sh`, quit Zen, and run:

```bash
./install.sh
```

`install.sh` checks every file in `src/` against `SHA256SUMS` to catch corrupted or incomplete files, refuses symlinks, and installs files with `0644` permissions. Because `SHA256SUMS` lives in the same repository, compare it against the checksums published in the release notes (or verify a signed tag) if you want independent verification. Then start Zen. The shortcut can be changed in `about:keyboard`.

Options for a specific profile folder or removing it again:

```bash
./install.sh --profile <dir>
./install.sh --uninstall
```

You can also install manually without running the script: copy `src/JS/zen-tab-snooze.uc.mjs` into `<profile>/chrome/JS/`, copy `src/resources/zen-tab-snooze/` into `<profile>/chrome/resources/`, and delete `<profile>/startupCache`.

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
