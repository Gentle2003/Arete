import { useEffect, useRef } from "react";

const ORBIT_COINS = ["BTC", "ETH", "SOL", "HYPE"];
const GLYPHS = ["Α", "Β", "Γ", "Δ", "Ε", "Ζ", "Η", "Θ", "Ι", "Κ", "Λ", "Μ"];

/**
 * The landing page's 3D emblem: the Arete mark floating inside three gold orbital rings
 * over a receding temple floor. Pure CSS 3D; the scene tilts toward the pointer.
 */
export function Hero3D() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let tx = 0, ty = 0, cx = 0, cy = 0;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    };
    const tick = () => {
      // Ease toward the pointer so the tilt feels weighted.
      cx += (tx - cx) * 0.06;
      cy += (ty - cy) * 0.06;
      el.style.setProperty("--tilt-y", `${cx * 14}deg`);
      el.style.setProperty("--tilt-x", `${-cy * 10}deg`);
      frame = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", onMove);
    frame = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="hero3d" ref={ref} aria-hidden="true">
      <div className="h3-floor" />
      <div className="h3-stage">
        <div className="h3-ring h3-ring-1">
          {GLYPHS.map((g, i) => (
            <span key={g} className="h3-glyph" style={{ transform: `rotate(${i * 30}deg) translateY(-50%)` }}>{g}</span>
          ))}
        </div>
        <div className="h3-ring h3-ring-2" />
        <div className="h3-ring h3-ring-3">
          {ORBIT_COINS.map((c, i) => (
            <span key={c} className="h3-coin-arm" style={{ transform: `rotate(${i * 90}deg)` }}>
              <span className="h3-coin">{c}</span>
            </span>
          ))}
        </div>
        <div className="h3-emblem">
          <span className="h3-glow" />
          <span className="h3-mark" />
        </div>
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i} className="h3-spark" style={{ ["--i" as string]: i }} />
        ))}
      </div>
      <div className="h3-caption">
        <span className="dot" /> ΑΡΕΤΗ · SELF CUSTODY BY DESIGN
      </div>
      <span className="h3-coord">ARETE / 01</span>
    </div>
  );
}
