# Zen Tab Snooze

-zts-preset-evening = Heute Abend
-zts-preset-tomorrow = Morgen
-zts-preset-weekend = Am Wochenende
-zts-preset-nextweek = Nächste Woche
-zts-preset-indefinitely = Unbegrenzt

## Vorgaben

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
    .label = Benutzerdefiniert…

## Tab-Kontextmenü

zen-tab-snooze-context-menu =
    .label =
        { $tabCount ->
            [1] Tab snoozen
           *[other] { $tabCount } Tabs snoozen
        }
    .accesskey = z

## Menüleiste (so heißen die Einträge auch in about:keyboard)

zen-tab-snooze-menubar-snooze =
    .label = Tab snoozen
zen-tab-snooze-menubar-list =
    .label = Gesnoozte Tabs
zen-tab-snooze-menubar-show =
    .label = Gesnoozte Tabs anzeigen
zen-tab-snooze-menubar-empty =
    .label = Keine gesnoozten Tabs

## Benutzerdefiniert

zen-tab-snooze-panel-title =
    { $tabCount ->
        [1] Tab snoozen
       *[other] { $tabCount } Tabs snoozen
    }
zen-tab-snooze-panel-reschedule-title = Snooze ändern
zen-tab-snooze-panel-mode-date = Datum & Uhrzeit
zen-tab-snooze-panel-mode-duration = Dauer
zen-tab-snooze-panel-date = Datum
zen-tab-snooze-panel-time = Uhrzeit
zen-tab-snooze-panel-duration = Snoozen für
zen-tab-snooze-panel-unit = Einheit
zen-tab-snooze-clock-minutes = Minuten
zen-tab-snooze-clock-hours = Stunden
zen-tab-snooze-unit-minutes =
    .label = { zen-tab-snooze-clock-minutes }
zen-tab-snooze-unit-hours =
    .label = { zen-tab-snooze-clock-hours }
zen-tab-snooze-unit-days =
    .label = Tage
zen-tab-snooze-unit-weeks =
    .label = Wochen
zen-tab-snooze-panel-prev-month =
    .title = Vorheriger Monat
zen-tab-snooze-panel-next-month =
    .title = Nächster Monat
zen-tab-snooze-panel-cancel = Abbrechen
zen-tab-snooze-panel-confirm = Snoozen
zen-tab-snooze-panel-save = Speichern
# $when: z. B. "morgen 09:00"
zen-tab-snooze-panel-summary = Zurück: { $when }
zen-tab-snooze-panel-past = Bitte eine spätere Zeit wählen
zen-tab-snooze-panel-invalid-time = Ungültige Uhrzeit
zen-tab-snooze-panel-invalid-duration = Dauer muss größer als 0 sein

## Hinweise

zen-tab-snooze-toast-snoozed =
    { $tabCount ->
        [1] Gesnoozt bis { $when }
       *[other] { $tabCount } Tabs gesnoozt bis { $when }
    }
zen-tab-snooze-toast-snoozed-indefinitely =
    { $tabCount ->
        [1] Tab gesnoozt
       *[other] { $tabCount } Tabs gesnoozt
    }
zen-tab-snooze-dismiss-alarm =
    .title = Markierung entfernen, ohne den Tab zu öffnen
zen-tab-snooze-toast-woke =
    { $tabCount ->
        [1] Tab ist zurück
       *[other] { $tabCount } Tabs sind zurück
    }
zen-tab-snooze-toast-failed = Snoozen fehlgeschlagen, Tab bleibt offen
zen-tab-snooze-toast-save-failed = Änderungen konnten nicht gespeichert werden
zen-tab-snooze-toast-load-failed = Gesnoozte Tabs konnten nicht geladen werden
zen-tab-snooze-toast-wake-failed = Nicht alle Tabs konnten zurückgeholt werden
zen-tab-snooze-toast-undo =
    .label = Rückgängig
zen-tab-snooze-toast-show =
    .label = Anzeigen
zen-tab-snooze-toast-removed = Snooze entfernt
zen-tab-snooze-notification-title =
    { $tabCount ->
        [1] Gesnoozter Tab ist zurück
       *[other] { $tabCount } gesnoozte Tabs sind zurück
    }

## Bibliothek

zen-tab-snooze-library-title = Gesnoozt
zen-tab-snooze-library-search =
    .placeholder = Suchen…
zen-tab-snooze-library-filter-title = Gesnoozte Tabs filtern…
zen-tab-snooze-library-filter-space = Arbeitsbereich
zen-tab-snooze-library-empty = Keine gesnoozten Tabs
zen-tab-snooze-library-no-results = Keine gesnoozten Tabs gefunden
zen-tab-snooze-library-indefinitely = { -zts-preset-indefinitely }
zen-tab-snooze-library-wake-all =
    .label = Alle gesnoozten Tabs zurückholen
zen-tab-snooze-row-wake =
    .title = Jetzt zurückholen
zen-tab-snooze-row-reschedule =
    .title = Snooze ändern
zen-tab-snooze-row-remove =
    .title = Entfernen
zen-tab-snooze-row-menu-wake =
    .label = Jetzt zurückholen
zen-tab-snooze-row-menu-wake-background =
    .label = Im Hintergrund zurückholen
zen-tab-snooze-row-menu-reschedule =
    .label = Snooze ändern…
zen-tab-snooze-row-menu-copy =
    .label = Link kopieren
zen-tab-snooze-row-menu-remove =
    .label = Entfernen
