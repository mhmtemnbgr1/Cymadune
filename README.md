<img src="app/icon.png" width="128" alt="Cymadune logo">

# Cymadune

A music player where sand takes the shape of your songs: a Chladni plate in the middle of a living desert, with a sandworm passing underneath.

![Sand patterns changing with the music](docs/plate.gif)

*The plate jumps to a new pattern when the song moves to a new chord or section.*

## Features

- Sand patterns change with the song's chords and sections, snapped to the beat
- Ten-band "sand" equalizer, day and night desert, four sand colours
- Your library is remembered between launches, stored locally on your computer
- English and Turkish interface

## The desert

![A sandworm passing under the dunes](docs/worm.gif)

*A sandworm travels under the desert and breaks up the dunes on its way (shown at 3× speed).*

## Night and workshop

![Night mode with the sand equalizer and sand colours](docs/night.gif)

*Night mode, sand colours and the sand equalizer.*

## Build

Windows, [Go](https://go.dev/dl/) 1.26 or newer, and Microsoft Edge or Google Chrome with WebGL2.

```powershell
cd app
go build -ldflags="-H=windowsgui -s -w" -o ../Cymadune.exe .
```

Run `Cymadune.exe`. It serves the embedded interface on `127.0.0.1` only and opens it in an app window.

## Keys

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Z / B | Previous / next song |
| ← → | Back or forward 5 seconds |
| ↑ ↓ | Volume |
| S | Scatter the sand |
| F | Full screen |

## Icon

The logo is drawn by code. To regenerate it (needs Python with Pillow and NumPy):

```powershell
cd app
python tools/logo.py
```

---

**Türkçe:** Cymadune, kumun şarkıya göre şekil aldığı bir müzik çalar. Derlemek için yukarıdaki komutu `app` klasöründe çalıştırın; arayüz dili sağ üstteki düğmeden değişir.
