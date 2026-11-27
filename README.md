# Lyra

Lyra plant, gestaltet und berechnet die Raumakustik eines Raums im Heimnetz. Der Raum
wird aus Elementen mit Material zusammengesetzt; eine Wellensimulation im Zeitbereich
zeigt danach, wie sich der Schall eines Lautsprechers im ganzen Raum verteilt.

## Funktionen

- **Raum aus Elementen**: Dämmung, Verkleidungen, Diffusoren, Möbel, Freiräume,
  Lautsprecher und Hörplätze als Quader mit Position, Abmessung und Material.
  Elemente lassen sich in der 3D-Ansicht verschieben, kopieren, spiegeln, gruppieren,
  ein- und ausschalten. Spätere Elemente überschreiben frühere, so schneidet ein
  „Freiraum“ Platz aus einer Dämmung.
- **Materialbibliothek** für alle Projekte: poröse Stoffe mit Strömungswiderstand
  (kPa·s/m²), schallharte Stoffe und Luft. Die Dicke ist die Abmessung des Elements.
  Eine Standardbibliothek mit Glas- und Mineralwolle, Basotect, Polyester, Polstern
  und Person ist enthalten und lässt sich wiederherstellen.
- **Lautsprecher** mit Abstrahlrichtung, Tieftönerhöhen, Kanälen, Pegel, Verzögerung
  und Polarität. Lautsprecher mit demselben Kanal spielen gemeinsam (z. B. ein DBA).
- **Wellensimulation** (FDTD) im Browser, Raster 10, 7,5 oder 5 cm (gültig bis 250,
  330 bzw. 500 Hz). Ergebnisse als 3D-Feld, als Schnittebenen und als Frequenzgang an
  jedem Punkt: Pegel, tiefster Einbruch und Welligkeit im Band, stehende Welle,
  Impuls mit Reflexionen. Eine Rechnung lässt sich als Vergleich merken.
- **REW-Messungen** (Textexport) je Kanal und Hörplatz importieren und über die
  Simulation legen.
- **Projekte** mit Vorlagen (leerer Raum, Eclipse Heimkino), automatischem Speichern,
  Rückgängig/Wiederholen und Varianten als Kopie. Gelöschte Projekte landen im
  Papierkorb unter `data/trash`.

## Modell und Grenzen

Lineare Akustik auf versetztem Gitter, poröse Stoffe als Volumen mit
Strömungswiderstand (Rayleigh-Modell), alles andere schallhart. Nicht enthalten:
Porosität und Tortuosität, Membran- und Plattenschwinger, Stoffbespannungen,
Luftdämpfung, nachgiebige Wände, Eigenfrequenzgang und Richtwirkung der
Lautsprecher (Punktquellen vor den Tieftönern). Pegel sind auf dieselbe Quelle im
Freifeld in 1 m bezogen.

## Betrieb

Ein Node.js-Server ohne Abhängigkeiten liefert Oberfläche und API aus und speichert
Projekte als JSON-Dateien unter `LYRA_DATA_DIR`. Gerechnet wird im Browser.

Lokal:

```sh
cd frontend && npm ci && npm run build
cd ../server && node server.mjs          # http://127.0.0.1:8000, Daten in ./data
```

Entwicklung mit Hot Reload: Server wie oben starten, dann `cd frontend && npm run dev`.

Heimserver: Docker-Image aus dem Repository bauen und mit [deploy/compose.yaml](deploy/compose.yaml)
im Caddy-Netz `nexus_default` starten. Die Daten liegen unter `/srv/lyra/data`.
[deploy/Caddyfile.lyra-site](deploy/Caddyfile.lyra-site) stellt Lyra unter
`https://lyra.home.arpa` bereit und erlaubt nur das Heimnetz `192.168.1.0/24` und das VPN `192.168.9.0/24`.
Lyra hat keine eigene Anmeldung.

## Prüfungen

```sh
cd server && npm test
cd frontend && npm test && npm run check && npm run build
```

## Aufbau

- `server/` – HTTP-Server, Dateispeicher, Standardmaterialien und Vorlagen (`seed/`)
- `frontend/src/lib/sim/` – Rechenkern (`core.ts`, läuft im Web Worker), Geometrie, Auswertung
- `frontend/src/lib/view/` – 3D-Ansicht mit three.js
- `frontend/src/components/` – Oberfläche (Svelte 5)
