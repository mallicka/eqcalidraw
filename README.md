# Eqcalidraw (MathDraw — SolidJS + Vite)

A hand-drawn math whiteboard forked and migrated from [aadilmallick/eqcalidraw](https://github.com/aadilmallick/eqcalidraw) to **SolidJS + Vite + TypeScript + Tailwind CSS**, upgraded with **serverless WebRTC board sharing** and a **Zoom-style camera & microphone streaming sidebar**.

## Features

- **Hand-drawn Sketch Engine (Rough.js)**: Rectangle (`R`), Diamond (`D`), Ellipse (`O`), Arrow (`A`), Line (`L`), Freehand Pen (`P`), Text Notes (`T`), Eraser (`E`), plus corner resize handles, snap-to-grid, grouping (`Ctrl+G`), z-order (`[` / `]`), duplicate (`Ctrl+D` / `Alt+Drag`), and multi-select marquee.
- **LaTeX Math Equations (KaTeX)**: Live KaTeX preview, quick math snippets, LaTeX-to-Unicode converter, card themes (Card / Glass / Minimal), curated formula presets, and double-click or `Enter`/`F2` editing.
- **Mathematical Function Plotting (D3 + Rough.js)**: Safe recursive-descent math expression parser (supports implicit multiplication like `2x`, `3sin(x)`, `ln(x)`, `pi`, `e`, no `eval`/`new Function`), sketchy or crisp curve rendering, configurable domain/range, and grid toggle.
- **WebRTC Real-time Board Sharing (`trystero/mqtt`)**: Click **Share** to create and copy a `?room=<id>` invite link. Peers joining the link automatically sync the full board, receive live updates, and see each other's real-time cursors—no custom backend required.
- **Zoom-style Video & Audio Sidebar**: Collapsible right-hand sidebar listing local and remote participant video streams, with **Mute/Unmute**, **Camera On/Off**, editable display name, avatar fallback when camera is off, and graceful no-device fallback.
- **Presentation Mode (`F5`)**: Distraction-free view with Laser Pointer (`L`) and Canvas Lock.
- **Dark & Light Mode + Export/Import**: Export full PNG snapshots (including plots, equations, and text), export/import JSON boards, and automatic `localStorage` persistence.

## Development

```bash
npm install
npm run dev
npm test
npm run build
```

## Deploy to Vercel

```bash
vercel login
vercel --prod
```
