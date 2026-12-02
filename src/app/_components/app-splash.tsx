"use client";

import { useEffect, useState } from "react";

/**
 * 起動時のスプラッシュ。トップや一覧の見出しと同じ欧文の書体（font-cond）で「Lull」を出し、
 * 下から浮かせてから全体を消す。reduced-motion では出さない
 */
export function AppSplash() {
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (mq.matches) {
        setRemoved(true);
        return;
      }
    }
    const t = setTimeout(() => setRemoved(true), 1100);
    return () => clearTimeout(t);
  }, []);

  if (removed) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-background"
      style={{
        animation: "lull-splash-fade 320ms ease-out 720ms forwards",
      }}
    >
      <span
        className="font-cond text-[96px] text-wine leading-[0.85] sm:text-[128px]"
        style={{ animation: "lull-splash-rise 480ms ease-out 40ms both" }}
      >
        Lull
      </span>
    </div>
  );
}
