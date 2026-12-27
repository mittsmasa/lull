import { ArrowUpRight, MapPin } from "@phosphor-icons/react/dist/ssr";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

type Props = {
  venue: string;
  address?: string | null;
  css?: SystemStyleObject;
  /**
   * button: 枠付きの独立ボタン（招待状などの単独 CTA 向け）
   * inline: テキストリンク（会場情報の直下に添える用途向け）
   */
  variant?: "button" | "inline";
};

/**
 * Google マップを新タブで開く導線。
 * lull 側で地図 iframe を持たない代わりに、ユーザーが慣れた地図アプリへ
 * 渡すだけのリンクを提供する。
 */
export function VenueLink({
  venue,
  address,
  css: cssProp,
  variant = "button",
}: Props) {
  const query = address ? `${venue} ${address}` : venue;
  const href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={css(
        {
          display: "inline-flex",
          alignItems: "center",
          gap: "2",
          alignSelf: "flex-start",
          letterSpacing: "0.05em",
          transition: "colors",
        },
        variant === "button" && {
          borderRadius: "sm",
          borderWidth: "1px",
          borderColor: "rule/60",
          bg: "ticket",
          px: "4",
          py: "2.5",
          fontSize: "sm",
          _hover: { borderColor: "ink/40", bg: "paper/40" },
        },
        variant === "inline" && {
          gap: "1.5",
          color: "ink2",
          fontSize: "xs",
          textUnderlineOffset: "4px",
          _hover: { color: "ink", textDecorationLine: "underline" },
        },
        cssProp,
      )}
    >
      {variant === "button" && (
        <MapPin className={css({ size: "4", color: "ink2" })} aria-hidden />
      )}
      <span>Google マップで開く</span>
      <ArrowUpRight className={css({ size: "3", color: "ink2" })} aria-hidden />
    </a>
  );
}
