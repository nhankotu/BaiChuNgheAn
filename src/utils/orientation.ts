import { useEffect, useState } from 'react';

export interface ViewportMode {
  width: number;
  height: number;
  isPortraitPhone: boolean;
  isMobileLandscape: boolean;
}

function readViewport(): ViewportMode {
  if (typeof window === 'undefined') {
    return { width: 1024, height: 768, isPortraitPhone: false, isMobileLandscape: false };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  return {
    width,
    height,
    isPortraitPhone: width < 768 && height > width,
    isMobileLandscape: width > height && height <= 540,
  };
}

export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(readViewport);

  useEffect(() => {
    const update = () => setMode(readViewport());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return mode;
}

export async function requestLandscapeFullscreen(): Promise<{
  locked: boolean;
  message?: string;
}> {
  if (typeof document === 'undefined') {
    return { locked: false };
  }

  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch {
    // Fullscreen can be blocked by iOS Safari; continue to try orientation lock or hint
  }

  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (mode: 'landscape' | 'portrait' | 'any') => Promise<void>;
    };
    if (orientation?.lock) {
      await orientation.lock('landscape');
      return { locked: true };
    }
  } catch {
    // Orientation lock rejected (e.g., iOS Safari or desktop)
  }

  return {
    locked: false,
    message:
      'Trên iPhone/iPad: hãy tắt khóa xoay màn hình trong Trung tâm điều khiển rồi xoay ngang điện thoại nhé!',
  };
}

export async function toggleFullscreenLandscape(): Promise<{
  active: boolean;
  message?: string;
}> {
  if (typeof document === 'undefined') return { active: false };
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch {
      // Ignore
    }
    return { active: false };
  }
  const res = await requestLandscapeFullscreen();
  return { active: Boolean(document.fullscreenElement) || res.locked, message: res.message };
}
