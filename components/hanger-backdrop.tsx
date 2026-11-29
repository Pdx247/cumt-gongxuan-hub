"use client";

import { useEffect, useRef } from "react";

/**
 * Living Liquid-Glass & Aurora ambient stage rendered exclusively when
 * Hanger Mode is active for eligible accounts.
 */
export default function HangerBackdrop() {
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let raf = 0;
    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.28;
    let currentX = targetX;
    let currentY = targetY;

    const tick = () => {
      raf = 0;
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      el.style.setProperty("--hx", `${currentX.toFixed(1)}px`);
      el.style.setProperty("--hy", `${currentY.toFixed(1)}px`);
      if (Math.abs(targetX - currentX) > 0.6 || Math.abs(targetY - currentY) > 0.6) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    const onMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      if (!raf) raf = window.requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={stageRef} className="hanger-stage" aria-hidden="true">
      <svg className="hanger-svg-defs" width="0" height="0" focusable="false">
        <defs>
          <filter id="hanger-liquid-caustic" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.011 0.016" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="34" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div className="hanger-aurora-layer">
        <span className="hanger-orb hanger-orb-1" />
        <span className="hanger-orb hanger-orb-2" />
        <span className="hanger-orb hanger-orb-3" />
        <span className="hanger-orb hanger-orb-4" />
      </div>
      <div className="hanger-prism-rings" />
      <div className="hanger-grid-mesh" />
      <div className="hanger-grain" />
      <div className="hanger-spotlight" />
    </div>
  );
}
