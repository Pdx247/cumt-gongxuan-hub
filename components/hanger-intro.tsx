"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

const LETTERS = ["H", "A", "N", "G", "E", "R"];
const SPARKS = [
  { angle: 18, dist: 150, delay: 0.08, size: 6 },
  { angle: 56, dist: 185, delay: 0.14, size: 5 },
  { angle: 95, dist: 160, delay: 0.1, size: 7 },
  { angle: 138, dist: 195, delay: 0.16, size: 5 },
  { angle: 176, dist: 155, delay: 0.06, size: 6 },
  { angle: 214, dist: 190, delay: 0.12, size: 5 },
  { angle: 252, dist: 165, delay: 0.18, size: 7 },
  { angle: 295, dist: 188, delay: 0.09, size: 5 },
  { angle: 334, dist: 158, delay: 0.15, size: 6 },
];

export default function HangerIntro({
  userName,
  onComplete,
}: {
  userName: string;
  onComplete: () => void;
}) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const exitAt = reduced ? 240 : 1480;
    const doneAt = reduced ? 480 : 1960;

    const exitTimer = window.setTimeout(() => setExiting(true), exitAt);
    const doneTimer = window.setTimeout(() => onComplete(), doneAt);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === " " || event.key === "Enter") {
        onComplete();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onComplete]);

  return (
    <div
      className={`hanger-intro ${exiting ? "exiting" : ""}`}
      role="presentation"
      onClick={onComplete}
      title="点击任意处跳过动画"
    >
      <div className="hanger-intro-bg" aria-hidden="true">
        <span className="hanger-intro-glow hanger-intro-glow-a" />
        <span className="hanger-intro-glow hanger-intro-glow-b" />
        <span className="hanger-intro-shockwave hanger-intro-shockwave-1" />
        <span className="hanger-intro-shockwave hanger-intro-shockwave-2" />
        <span className="hanger-intro-prism-halo" />
      </div>

      <div className="hanger-intro-sparks" aria-hidden="true">
        {SPARKS.map((spark, index) => (
          <i
            key={index}
            style={{
              ["--a" as string]: `${spark.angle}deg`,
              ["--d" as string]: `${spark.dist}px`,
              ["--delay" as string]: `${spark.delay}s`,
              ["--sz" as string]: `${spark.size}px`,
            }}
          />
        ))}
      </div>

      <div className="hanger-intro-core">
        <div className="hanger-intro-emblem" aria-hidden="true">
          <span className="hanger-intro-emblem-ring" />
          <span className="hanger-intro-emblem-glass">
            <Sparkles />
          </span>
        </div>

        <div className="hanger-intro-wordmark" aria-label="HANGER MODE">
          <div className="hanger-intro-letters">
            {LETTERS.map((char, index) => (
              <span key={index} style={{ animationDelay: `${0.2 + index * 0.055}s` }}>
                {char}
              </span>
            ))}
          </div>
          <span className="hanger-intro-mode-tag">MODE</span>
        </div>

        <div className="hanger-intro-beam" aria-hidden="true" />

        <p className="hanger-intro-sub">
          <span>LIQUID GLASS</span>
          <i aria-hidden="true" />
          <span>{userName ? `WELCOME, ${userName}` : "EXCLUSIVE EDITION"}</span>
        </p>
      </div>
    </div>
  );
}
