import { useEffect, useRef } from 'react';
import type { FxBurst } from '../types/card';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  life: number;
  maxLife: number;
  color: string;
  ribbon: boolean;
}

interface Shockwave {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

const MAX_PARTICLES = 90;
const GOLD_PALETTE = ['#fae39c', '#e5be67', '#f59e0b', '#34d399', '#fb7185'];

export function FxCanvas({ fxEvent }: { fxEvent: FxBurst | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const poolRef = useRef<Particle[]>(
    Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 4,
      rot: 0,
      vRot: 0,
      life: 0,
      maxLife: 1,
      color: '#fae39c',
      ribbon: false,
    }))
  );
  const shockRef = useRef<Shockwave>({
    active: false,
    x: 0,
    y: 0,
    radius: 0,
    maxRadius: 200,
    alpha: 0,
    color: '#e5be67',
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!fxEvent) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const cx = w * 0.5;
    const cy = h * 0.46;

    const isWin = fxEvent.type === 'win';
    const spawnCount = isWin ? 78 : 40;
    const pool = poolRef.current;

    let spawned = 0;
    for (let i = 0; i < pool.length && spawned < spawnCount; i++) {
      const p = pool[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.ribbon = isWin;
      if (isWin) {
        p.x = cx + (Math.random() - 0.5) * w * 0.5;
        p.y = h * 0.16 + Math.random() * 40;
        p.vx = (Math.random() - 0.5) * 6;
        p.vy = -2.5 - Math.random() * 5;
        p.size = 5 + Math.random() * 5;
        p.maxLife = 1.4 + Math.random() * 0.8;
      } else {
        const angle = (Math.PI * 2 * spawned) / spawnCount + (Math.random() - 0.5) * 0.35;
        const speed = 3.2 + Math.random() * 6.8;
        p.x = cx;
        p.y = cy;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 1.2;
        p.size = 3 + Math.random() * 4.5;
        p.maxLife = 0.65 + Math.random() * 0.45;
      }
      p.rot = Math.random() * Math.PI * 2;
      p.vRot = (Math.random() - 0.5) * 0.25;
      p.color = GOLD_PALETTE[spawned % GOLD_PALETTE.length];
      spawned++;
    }

    shockRef.current = {
      active: true,
      x: cx,
      y: cy,
      radius: 18,
      maxRadius: Math.min(w, h) * 0.36,
      alpha: 0.85,
      color: fxEvent.type === 'sam' ? '#fb7185' : '#fae39c',
    };

    if (rafRef.current !== null) return;

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) {
        rafRef.current = null;
        return;
      }

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let anyActive = false;

      const sw = shockRef.current;
      if (sw.active) {
        anyActive = true;
        sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 11);
        sw.alpha -= dt * 2.4;
        if (sw.alpha <= 0.02) {
          sw.active = false;
        } else {
          ctx.save();
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
          ctx.strokeStyle = sw.color;
          ctx.globalAlpha = sw.alpha;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.restore();
        }
      }

      for (const p of pool) {
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        anyActive = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.vy += p.ribbon ? 11 * dt : 7.5 * dt;
        p.rot += p.vRot;

        const progress = p.life / p.maxLife;
        const alpha = progress < 0.2 ? 1 : Math.max(0, 1 - (progress - 0.2) / 0.8);

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        if (p.ribbon) {
          ctx.fillRect(-p.size * 0.6, -p.size * 0.3, p.size * 1.2, p.size * 0.6);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (anyActive) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [fxEvent]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-40 h-full w-full"
      aria-hidden="true"
    />
  );
}
