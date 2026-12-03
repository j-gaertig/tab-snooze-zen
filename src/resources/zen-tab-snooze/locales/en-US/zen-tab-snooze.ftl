# Zen Tab Snooze

-zts-preset-evening = This Evening
-zts-preset-tomorrow = Tomorrow
-zts-preset-weekend = This Weekend
-zts-preset-nextweek = Next Week
-zts-preset-indefinitely = Indefinitely

## Presets

zen-tab-snooze-preset-evening-item =
    .label = { -zts-preset-evening }
zen-tab-snooze-preset-tomorrow-item =
    .label = { -zts-preset-tomorrow }
zen-tab-snooze-preset-weekend-item =
    .label = { -zts-preset-weekend }
zen-tab-snooze-preset-nextweek-item =
    .label = { -zts-preset-nextweek }
zen-tab-snooze-preset-indefinitely-item =
    .label = { -zts-preset-indefinitely }
zen-tab-snooze-custom-item =
    .label = Custom…

## Tab context menu

zen-tab-snooze-context-menu =
    .label =
        { $tabCount ->
            [1] Snooze Tab
           *[other] Snooze { $tabCount } Tabs
        }
    .accesskey = z

## Menu bar (these are also the names about:keyboard shows)

zen-tab-snooze-menubar-snooze =
    .label = Snooze Tab
zen-tab-snooze-menubar-list =
    .label = Snoozed Tabs
zen-tab-snooze-menubar-show =
    .label = Show Snoozed Tabs
zen-tab-snooze-menubar-empty =
    .label = No Snoozed Tabs

## Custom

zen-tab-snooze-panel-title =
    { $tabCount ->
        [1] Snooze Tab
       *[other] Snooze { $tabCount } Tabs
    }
zen-tab-snooze-panel-reschedule-title = Change Snooze
zen-tab-snooze-panel-mode-date = Date & Time
zen-tab-snooze-panel-mode-duration = Duration
zen-tab-snooze-panel-date = Date
zen-tab-snooze-panel-time = Time
zen-tab-snooze-panel-duration = Snooze for
zen-tab-snooze-panel-unit = Unit
zen-tab-snooze-unit-minutes =
    .label = Minutes
zen-tab-snooze-unit-hours =
    .label = Hours
zen-tab-snooze-unit-days =
    .label = Days
zen-tab-snooze-unit-weeks =
    .label = Weeks
zen-tab-snooze-panel-prev-month =
    .title = Previous month
zen-tab-snooze-panel-next-month =
    .title = Next month
zen-tab-snooze-panel-cancel = Cancel
zen-tab-snooze-panel-confirm = Snooze
zen-tab-snooze-panel-save = Save
# $when: e.g. "tomorrow 09:00"
zen-tab-snooze-panel-summary = Back: { $when }
zen-tab-snooze-panel-past = That's in the past

## Toasts

zen-tab-snooze-toast-snoozed =
    { $tabCount ->
        [1] Snoozed until { $when }
       *[other] { $tabCount } tabs snoozed until { $when }
    }
zen-tab-snooze-toast-snoozed-indefinitely =
    { $tabCount ->
        [1] Tab snoozed
       *[other] { $tabCount } tabs snoozed
    }
zen-tab-snooze-toast-woke =
    { $tabCount ->
        [1] Tab is back
       *[other] { $tabCount } tabs are back
    }
zen-tab-snooze-toast-failed = Couldn't snooze, the tab stays open
zen-tab-snooze-toast-removed = Snooze removed
zen-tab-snooze-notification-title =
    { $tabCount ->
        [1] A snoozed tab is back
       *[other] { $tabCount } snoozed tabs are back
    }

## Library

zen-tab-snooze-library-title = Snoozed
zen-tab-snooze-library-tab = Snoozed
zen-tab-snooze-library-search =
    .placeholder = Search Tabs…
zen-tab-snooze-library-filter-title = Filter Snoozed Tabs…
zen-tab-snooze-library-filter-space = Space
zen-tab-snooze-library-empty = No snoozed tabs
zen-tab-snooze-library-no-results = No snoozed tabs found
zen-tab-snooze-library-indefinitely = { -zts-preset-indefinitely }
zen-tab-snooze-library-wake-all =
    .label = Wake All Snoozed Tabs
zen-tab-snooze-row-wake =
    .title = Wake now
zen-tab-snooze-row-reschedule =
    .title = Change snooze
zen-tab-snooze-row-remove =
    .title = Remove
zen-tab-snooze-row-menu-wake =
    .label = Wake Now
zen-tab-snooze-row-menu-wake-background =
    .label = Wake in Background
zen-tab-snooze-row-menu-reschedule =
    .label = Change Snooze…
zen-tab-snooze-row-menu-copy =
    .label = Copy Link
zen-tab-snooze-row-menu-remove =
    .label = Remove
