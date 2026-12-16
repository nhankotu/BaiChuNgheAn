# 52-Card Animations, Geometry & VFX Reference

Concrete formulas and patterns for React + TypeScript + `motion/react` + CSS 3D + Canvas2D.

---

## 1. Dynamic Fan-Hand Geometry (1 to 13+ Cards)

Compute each card's transform relative to the hand center so corner indices stay legible on `360px` phones and `1440px` monitors alike:

```ts
export interface FanPose {
  x: number;
  y: number;
  rotate: number;
  zIndex: number;
}

export function computeFanPose(
  index: number,
  total: number,
  containerWidth: number,
  cardWidth: number,
  isSelected: boolean
): FanPose {
  if (total <= 0) return { x: 0, y: 0, rotate: 0, zIndex: 1 };

  const mid = (total - 1) / 2;
  const offset = index - mid; // symmetric around 0

  // Keep total horizontal span inside container with safe side padding
  const maxSpan = Math.max(cardWidth, containerWidth - cardWidth - 24);
  const idealStep = cardWidth * 0.48; // ~52% overlap reveals corner rank & suit cleanly
  const stepX = total > 1 ? Math.min(idealStep, maxSpan / (total - 1)) : 0;

  // Gentle wrist arc: narrower angle when few cards, capped for 13+ cards
  const maxTotalAngle = Math.min(34, total * 2.8);
  const angleStep = total > 1 ? maxTotalAngle / (total - 1) : 0;
  const rotate = offset * angleStep;

  // Parabolic arc drop at outer edges + crisp vertical pop when selected
  const normalized = mid > 0 ? offset / mid : 0;
  const arcDrop = normalized * normalized * Math.min(18, total * 1.4);
  const selectLift = isSelected ? -20 : 0;

  return {
    x: offset * stepX,
    y: arcDrop + selectLift,
    rotate,
    zIndex: index + 1,
  };
}
```

**Tip:** Keep `transform-origin: 50% 140%` for gentle wrist rotation, and apply `selectLift` along the card's local Y axis (or slightly above neighbors) without changing DOM order so `zIndex` never flickers.

---

## 2. Curved Bézier Deal Choreography

- **Timings**: Riffle pre-pulse `240–320ms`; per-card flight `280–340ms` with `cubic-bezier(0.22, 1, 0.36, 1)`; stagger `38–50ms` per card (`13 * 4 * 42ms ≈ 2.2s` full 52-card deal, or batch-flick 2–3 at once for fast restarts).
- **Arc Offset Trick (GPU-only)**: Animate `x` and `y` via `motion/react` keyframes `[deckX, midArcX, seatX]` and `[deckY, midArcY - 36, seatY]` alongside `rotate: [0, -8, targetRotate]` and `scale: [0.72, 1.04, 1]`.

---

## 3. 3D Card Flip + Specular Light Sweep

```tsx
<div className="relative aspect-[5/7] [perspective:1000px]">
  <motion.div
    className="relative h-full w-full [transform-style:preserve-3d]"
    animate={{ rotateY: faceUp ? 0 : 180 }}
    transition={{ type: "spring", stiffness: 280, damping: 24, mass: 0.9 }}
  >
    {/* Front Face */}
    <div className="absolute inset-0 overflow-hidden rounded-xl [backface-visibility:hidden]">
      {frontSvg}
      {/* Subtle luxury foil gloss */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/15 to-transparent opacity-60" />
    </div>

    {/* Back Face */}
    <div className="absolute inset-0 overflow-hidden rounded-xl [backface-visibility:hidden] [transform:rotateY(180deg)]">
      {backSvg}
    </div>
  </motion.div>
</div>
```

---

## 4. Gold-Foil Holographic Sheen (Power Cards / Winning Cards)

Drive two CSS variables (`--mx`, `--my` in `0%..100%`) on hover/tilt without React state updates:

```css
.card-gold-foil::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  mix-blend-mode: soft-light;
  opacity: 0.75;
  background: radial-gradient(
    circle at var(--mx, 50%) var(--my, 35%),
    rgba(255, 232, 150, 0.65) 0%,
    rgba(212, 175, 55, 0.25) 32%,
    transparent 65%
  );
}
```

---

## 5. Mobile Multi-Card Scrub & Flick-to-Play State Machine

Use Pointer Events (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerCancel`) on the hand container with `touch-action: none`:

1. **`pointerdown`**: Record `{ startX, startY, startTime, initialCardId }`, capture pointer (`setPointerCapture`).
2. **`pointermove`**:
   - Compute `dx = clientX - startX`, `dy = clientY - startY`.
   - **Tap vs Gesture deadzone**: Stay idle until `Math.hypot(dx, dy) > 8`.
   - **Horizontal scrub (`|dx| >= |dy|`)**: Hit-test card rects along `clientX` and toggle/add cards matching the initial card's target state (select if initial was unselected, deselect if selected). Fire tiny haptic (`navigator.vibrate?.(6)`) when crossing into a newly toggled card.
   - **Vertical flick (`dy < -16 && |dy| > |dx|`)**: Enter drag-play mode; move all currently selected cards 1:1 with `(dx, dy)` via `useMotionValue` (`x`, `y`)—zero React re-renders during drag.
3. **`pointerup`**:
   - If still inside `<= 8px` deadzone → treat as clean tap-toggle on `initialCardId`.
   - If in drag-play mode and (`dy < -90` or upward velocity `< -550 px/s`) and selection is playable → commit play (cards morph cleanly into the center pile via `layoutId`). Otherwise spring back to `computeFanPose` (`stiffness: 420, damping: 28`).

---

## 6. Pooled Canvas2D Combo & Victory VFX

Keep a single fixed `pointer-events-none` `<canvas>` overlay sized to `devicePixelRatio` (capped at `2` for mobile battery/FPS) with a pre-allocated particle pool (`MAX_PARTICLES = 90`):

- **Combo Slam (Tứ Quý / Đôi Thông / Sảnh Rồng)**: Spawn 28–45 gold & emerald spark streaks radiating from the center pile + 1 expanding shockwave ring (`260ms`) + damped table container micro-shake (`±4px`, `180ms`, skipped if `prefers-reduced-motion`).
- **Round Win**: Spawn 70–90 lightweight gold/crimson tumbling ribbon particles from top-center, auto-pausing `requestAnimationFrame` as soon as active particle count returns to `0` so idle GPU usage stays `0%`.
