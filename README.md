# ChitraDost — Drawing Canvas

**Khali page, tumhari marzi.** A free in-browser drawing studio — no sign-up, no uploads, everything stays on your device.

Live: https://siddhesh3586.github.io/drawing-canvas/

## Features
- Tools: pen (pressure-aware), translucent marker, eraser, line, box, circle, flood-fill bucket
- 18-colour curated palette + custom colour picker + recent colours
- Brush size & opacity with live preview and an on-canvas brush cursor ring
- 5 papers: cream, white, grid, dots, blackboard
- 4 colouring templates: mandala, house + sun, flower, rocket (undo brings your old drawing back)
- Undo/redo (30 steps), two-tap clear, keyboard shortcuts (B/M/E/L/R/O/F, [ ], Ctrl+Z/Y)
- Autosave: close the page and your drawing is still there
- Gallery: save up to 12 drawings in browser storage, reload, download or delete
- PNG download at 1600px with the paper composited in
- Touch, mouse and stylus support; mobile-first; reduced-motion friendly

## Tech
Plain HTML/CSS/vanilla JS. Canvas 2D with quadratic-curve stroke smoothing and a scanline flood fill. `localStorage` for autosave + gallery. No backend, no tracking, no external requests.
