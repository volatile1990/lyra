# Lyra

Lyra ist eine Anwendung für Markus' Heimserver: Raumakustik planen, gestalten und per Wellensimulation berechnen.

- Oberfläche, Meldungen und Dokumentation auf Deutsch; Code und Commit-Nachrichten auf Englisch.
- Keine eigene Anmeldung. Der Zugang läuft über Caddy (`lyra.home.arpa`) und ist auf das Heimnetz `192.168.1.0/24` und das VPN `192.168.9.0/24` beschränkt. Schreibende API-Aufrufe prüfen die Herkunft (Origin gleich Host).
- Daten liegen als JSON-Dateien unter `LYRA_DATA_DIR` (Heimserver: `/srv/lyra/data`). Gelöschte Projekte wandern nach `trash/`, nichts wird endgültig gelöscht.
- Gerechnet wird im Browser (Web Worker). Der Server bleibt ohne Abhängigkeiten außer Node.js.
- Die Vorlage `server/seed/templates/eclipse.json` enthält Markus' Kinoraum und REW-Messungen. Markus hat am 27.11.2026 freigegeben, sie im öffentlichen Repository `volatile1990/lyra` zu veröffentlichen.
- Bereitstellung auf dem Heimserver nur nach ausdrücklicher Freigabe durch Markus, nach dem Muster von Orbit (Docker, `nexus_default`, Caddy-Site).
- Prüfungen vor jedem Commit: `server: npm test`, `frontend: npm test`, `npm run check`, `npm run build`.
