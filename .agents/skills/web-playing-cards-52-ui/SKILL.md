---
name: web-playing-cards-52-ui
description: >-
  Builds luxury, silky-smooth 52-card playing card UIs, animations, combo VFX,
  Web Audio cues, and responsive 4-player card tables for web mobile and desktop.
  Use when creating or polishing playing card components, dealing/shuffling/fanning
  hands, 3D card flips, multi-card drag/flick gestures, card-table surfaces,
  opponent seat HUDs, or victory/combo particle effects.
---

# Web Playing Cards 52-Card UI & VFX

Build a tactile, high-craft 52-card table that looks like a bespoke luxury card room and feels 60fps-native on both mobile touchscreens and desktop browsers.

For concrete geometry formulas, React + `motion/react` recipes, CSS 3D flip markup, holographic sheen, and pooled Canvas2D celebration particles, read [card-animations-vfx.md](./references/card-animations-vfx.md).

---

## 1. Visual Direction & Luxury Card Craft

- **Standard Ratio**: Lock every card container to `aspect-ratio: 5 / 7` (`2.5 : 3.5` poker proportion) with rounded corners (`clamp(6px, 1.1vw, 12px)`) and crisp `1px` inner hairline border.
- **Crisp Inline SVG Card Faces**:
  - Render ranks (`A, 2–10, J, Q, K`) and suits (`♠ ♥ ♦ ♣`) as scalable vector SVGs—never blurry raster PNGs.
  - Place bold **top-left and inverted bottom-right corner indices** cleanly inside a safe edge margin so fanned/overlapped cards remain 100% readable.
  - Support an optional **4-color deck toggle** (`♠` charcoal, `♥` crimson, `♦` royal blue, `♣` emerald) for instant suit scanning on small phone screens.
  - Give power cards (`A`, `2`, and court cards `J/Q/K`) subtle **gilded gold-foil accents** and court medallions, plus an ornate geometric **SVG filigree card back**.
- **Royal Felt Table Surface**:
  - Layer a deep emerald (`#0c3b2e` → `#051b14`), imperial crimson, or midnight velvet radial spotlight gradient centered over the play zone.
  - Overlay a subtle low-opacity SVG noise/weave texture (`opacity: 0.04–0.07`), an outer padded stitched rail rim, and an edge vignette that focuses eyes on the center trick pile.
- **Elevation-Coupled Shadows**:
  - Tie shadow softness and Y-offset directly to card Z-height: flat resting cards (`0 2px 6px rgba(0,0,0,0.28)`), popped/selected cards (`0 12px 22px rgba(0,0,0,0.42)`), actively dragged cards (`0 22px 36px rgba(0,0,0,0.55)`).

---

## 2. 4-Player Responsive Table Architecture (Mobile + PC)

- **Viewport Lock**: Use `height: 100dvh`, `overflow: hidden`, `padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)`.
- **4-Seat Layout**:
  - **Bottom**: Local player's interactive fanned hand + compact floating action bar (`Play`, `Pass`, `Sort`, `Clear` — positioned above thumb arc, `>= 44x44px` hit targets).
  - **Left / Top / Right**: Opponents with avatar badge, compact fanned card-back mini-stack, remaining card count pill, circular SVG turn-timer ring, and an active-turn golden glow.
  - **Portrait Mobile Adaptation**: Tuck Left/Right opponents compactly onto upper-side rails so the center trick zone and bottom fanned hand never collide or clip corner indices.
  - **Optional Voice Chat Indicators**: Display a subtle pulsing audio-level halo around the speaking player's avatar ring plus a non-intrusive floating `Mic Mute / Unmute` pill.

---

## 3. Core 52-Card Animations & Feel

Coordinate timing with `animate`, `choreograph`, and `game-feel`—never block player input waiting for decorative animations to finish:

1. **Riffle Shuffle & Curved Deal**: Center deck ripples briefly (`~320ms`), then cards fly along curved quadratic arcs into each seat with a tight `35–55ms` stagger and subtle rotation settle (`±4°`).
2. **Dynamic Fanning (1–13+ Cards)**: Compute fan `spreadAngle`, `arcDrop`, and horizontal `overlapX` from card count `N` and container width `W` so cards arc naturally like a human wrist without overflowing mobile widths.
3. **3D Card Flip**: Use `perspective: 1000px`, `transform-style: preserve-3d`, `backface-visibility: hidden`, `rotateY(0deg → 180deg)` with a mid-flip specular light sweep and dynamic shadow stretch.
4. **Interruptible Selection & Play**:
   - **Tap-pop**: Instant spring lift (`translateY(-18px)`) + gold outline glow.
   - **Drag-scrub multi-select**: Slide one finger horizontally across the hand to toggle/select a run or pair smoothly.
   - **Flick-up-to-play**: Dragging selected cards upward past a velocity/distance threshold commits the play via `motion/react` `layoutId` into the center pile with natural `±6°` landing scatter; releasing below threshold snaps smoothly back to the fan.
5. **Combo & Victory VFX**: Reserve impact juice (micro `3–5px` damped table shake, gold radial shockwave ring, pooled Canvas2D gold sparks/confetti) strictly for big combos (e.g., Tứ Quý, Đôi Thông, Royal Flush) and round wins.

---

## 4. Web Audio Procedural SFX

- Synthesize crisp, zero-latency card cues via Web Audio API (filtered noise burst for card slide/riffle, short woody snap for card slam, warm harmonic chime for turn start / win) — zero large MP3 downloads required.
- Always unlock `AudioContext` on the first user pointer gesture (required on iOS Safari) and honor a persistent UI Mute toggle.

---

## 5. Non-Negotiable Performance & Ergonomics Gates

- **Composite-Only Motion**: Animate exclusively `transform` (`translate3d`, `scale`, `rotate`, `rotateY`) and `opacity`. Never animate `top`, `left`, `width`, `height`, or `box-shadow` directly on 13+ cards simultaneously (use a pseudo-element opacity fade for hover/drag shadow boost).
- **Touch Hygiene**: Set `touch-action: none` on the interactive hand container, `user-select: none`, and `-webkit-tap-highlight-color: transparent` across all cards and controls.
- **Node Ceiling**: Keep at most 52 card nodes mounted on the table; avoid triggering full-hand React re-renders during 60fps pointer drags (drive active drag position via `useMotionValue` or refs).
- **Accessibility**: Respect `prefers-reduced-motion: reduce` by disabling screen shake, confetti particles, and curved flights in favor of crisp `120ms` opacity/scale transitions.
