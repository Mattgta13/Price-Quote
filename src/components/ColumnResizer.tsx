import { useEffect, useRef, useState } from 'react';

const KEY = 'price-quote.formWidth.v1';
const MIN = 280; // narrowest the entry column can get
const PREVIEW_MIN = 240; // always leave this much for the quote
const DEFAULT = 460;

const clamp = (w: number) => Math.round(Math.max(MIN, Math.min(w, window.innerWidth - PREVIEW_MIN)));
const defaultWidth = () => clamp(Math.min(DEFAULT, window.innerWidth * 0.5));

/** Width of the entry column, remembered in this browser. */
export function useFormWidth(): [number, (w: number) => void, () => void] {
  const [width, setWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem(KEY));
      return v > 0 ? clamp(v) : defaultWidth();
    } catch {
      return defaultWidth();
    }
  });

  const set = (w: number) => {
    const c = clamp(w);
    setWidth(c);
    try {
      localStorage.setItem(KEY, String(c));
    } catch {
      /* storage unavailable: width just isn't remembered */
    }
  };
  const reset = () => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    setWidth(defaultWidth());
  };

  // Keep it on screen when the window shrinks
  useEffect(() => {
    const fit = () => setWidth((w) => clamp(w));
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  return [width, set, reset];
}

/** Drag handle between the entry form and the quote preview. Double-click resets it. */
export function ColumnResizer({ width, onWidth, onReset }: { width: number; onWidth: (w: number) => void; onReset: () => void }) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [active, setActive] = useState(false);

  return (
    <div
      className={active ? 'col-resizer active' : 'col-resizer'}
      role="separator"
      aria-orientation="vertical"
      aria-label="Drag to resize the entry fields"
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, w: width };
        e.currentTarget.setPointerCapture(e.pointerId);
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (drag.current) onWidth(drag.current.w + e.clientX - drag.current.x);
      }}
      onPointerUp={() => {
        drag.current = null;
        setActive(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onWidth(width - 20);
        else if (e.key === 'ArrowRight') onWidth(width + 20);
      }}
    >
      <div className="grip" />
    </div>
  );
}
