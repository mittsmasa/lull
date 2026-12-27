"use client";

import { useEffect, useState } from "react";
import { css } from "@/styled-system/css";
import { SPLASH_ATTR } from "./splash-gate";

/**
 * 起動時のスプラッシュ。トップや一覧の見出しと同じ欧文の書体（font-cond）で「Lull」を出し、
 * 下から浮かせてから全体を消す。
 * 出すかどうかは splash-gate の `<head>` のスクリプトが決め、`<html data-splash>` のときだけ見える。
 * 見えないときはすぐ外す
 */
export function AppSplash() {
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute(SPLASH_ATTR)) {
      setRemoved(true);
      return;
    }
    const t = setTimeout(() => {
      root.removeAttribute(SPLASH_ATTR);
      setRemoved(true);
    }, 1100);
    return () => clearTimeout(t);
  }, []);

  if (removed) return null;

  return (
    <div
      aria-hidden
      className={css({
        pointerEvents: "none",
        position: "fixed",
        inset: "0",
        zIndex: "100",
        display: "none",
        alignItems: "center",
        justifyContent: "center",
        bg: "paper",
        "html[data-splash] &": { display: "flex" },
      })}
      style={{
        animation: "lull-splash-fade 320ms ease-out 720ms forwards",
      }}
    >
      <span
        className={css({
          textStyle: "cond",
          fontSize: { base: "96px", sm: "128px" },
          color: "wine",
          lineHeight: "0.85",
        })}
        style={{ animation: "lull-splash-rise 480ms ease-out 40ms both" }}
      >
        Lull
      </span>
    </div>
  );
}
