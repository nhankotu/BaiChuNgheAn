# Project Instructions — 4-Player Online 52-Card Web Game

## Goal
Build a luxury, silky-smooth 4-player online 52-card game playable seamlessly on mobile phones and desktop browsers, with optional toggleable microphone voice chat.

## Skill Routing & Precedence
All project skills live in `.agents/skills/`. Use the right skill for each concern without duplicating rules:

1. **52-Card Rendering, Table Luxury & Card VFX (Highest Priority for Card UI)**
   - `web-playing-cards-52-ui`: SVG 52-card faces/backs, royal felt table, 4-seat layout, dynamic fan geometry, curved deal, 3D flip, scrub/flick gestures, combo Canvas2D VFX, Web Audio SFX.
   - `game-visuals`: Lighting, vignette, felt materials, specular sheen, and particle polish.
2. **Design System, Palette, Typography & Polish**
   - `ui-ux-pro-max`: Run `.agents/skills/ui-ux-pro-max/scripts/search.py` to generate cohesive palettes, typography scales, contrast checks, and luxury UI tokens for lobbies, dialogs, and HUD panels.
3. **Motion Physics, Multi-Element Timing & Native Mobile Feel**
   - `animate`: Spring physics, easing curves, interruptible transitions.
   - `choreograph`: Staggered dealing, turn transitions, and multi-card sequences that never block input.
   - `gestures`: 1:1 pointer tracking and velocity-based flick/drag physics.
   - `animation-performance`: 60fps frame budget and GPU composite-only motion.
   - `mobile-native`: `100dvh`, `env(safe-area-inset-*)`, sticky-hover prevention, zero tap delay.
   - `pick-ui-library`: Choosing headless accessible UI primitives (dialogs, drawers, toasts) for lobby/settings.
4. **Game Feel & Responsive Multi-Aspect HUD**
   - `game-feel`: Impact juice (damped micro-shake, shockwaves, anticipation, audio sync) for power plays.
   - `game-ui-ux`: Safe-area anchors and aspect-ratio adaptation across portrait phones, landscape phones, and wide desktop screens.

## Non-Negotiable Quality Gates
- Animate exclusively GPU composite properties (`transform`, `opacity`); keep `<= 52` DOM card nodes on the table.
- Enforce mobile touch ergonomics (`100dvh`, `env(safe-area-inset-*)`, `touch-action: none` on hand drag zones, `>= 44x44px` action hit targets).
- Respect `prefers-reduced-motion: reduce` across all animations, shakes, and particle overlays.
