import { HandArt } from "@/components/lull/hand-art";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";
import { type BandTitleScale, bandTitleSizes } from "./band-title";

/**
 * 招待状側（.lv-*）の小さな部品。招待状のページだけで使う。
 * 寸法はキャンバスの lull-invite.css に合わせる。
 */

/** 小さなラベル（.lv-tab） */
export function InviteTab({
  tone = "solid",
  css: cssProp,
  children,
}: {
  tone?: "solid" | "line" | "mute" | "card";
  css?: SystemStyleObject;
  children: React.ReactNode;
}) {
  return (
    <span
      className={css(
        {
          display: { base: "inline-flex" },
          h: "5",
          alignItems: "center",
          alignSelf: "flex-start",
          whiteSpace: "nowrap",
          px: "2",
          textStyle: "num",
          fontSize: "10px",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        },
        tone === "solid" && { bg: "wine", color: "ticket" },
        tone === "line" && {
          color: "wine",
          shadow: "inset 0 0 0 1.5px var(--l-wine)",
        },
        tone === "mute" && {
          color: "ink2",
          shadow: "inset 0 0 0 1px var(--l-line)",
        },
        tone === "card" && { bg: "ticket", color: "wine" },
        cssProp,
      )}
    >
      {children}
    </span>
  );
}

/** 招待状のページ全体の地 */
export function InviteShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={css({
        minH: "100dvh",
        bg: "paper",
        pb: "max(2.5rem, env(safe-area-inset-bottom))",
        color: "ink",
        fontSize: "sm",
        lineHeight: "1.6",
      })}
    >
      {children}
    </div>
  );
}

/**
 * ワインの帯（招待状の頭）。大きな文字は会の名前（U4）。
 * tall は帯の下に半券やパネルを重ねる画面、short は重ねない画面
 */
export function InviteBand({
  eyebrow,
  title,
  sub,
  height = "tall",
  scale = "large",
  art = true,
}: {
  eyebrow?: React.ReactNode;
  title: string;
  sub?: React.ReactNode;
  height?: "tall" | "short";
  scale?: BandTitleScale;
  art?: boolean;
}) {
  const size = bandTitleSizes(title, scale);
  return (
    <header
      className={css(
        {
          position: "relative",
          display: "flex",
          flexDirection: { base: "column" },
          gap: { base: "1.5" },
          bg: "wine",
          px: { base: "6" },
          pt: "8",
          color: "ticket",
        },
        height === "tall" ? { pb: "62px" } : { pb: "7" },
        {
          flexDirection: { lg: "row" },
          alignItems: { lg: "flex-end" },
          justifyContent: { lg: "space-between" },
          gap: { lg: "10" },
          px: { lg: "16" },
          py: { lg: "7" },
        },
      )}
    >
      <div
        className={css({
          position: "relative",
          zIndex: "1",
          display: "flex",
          minW: "0",
          flexDirection: "column",
          gap: "1.5",
        })}
      >
        {eyebrow && (
          <div
            className={css({
              pr: { base: "28", lg: "0" },
              textStyle: "num",
              fontSize: { base: "11px", lg: "xs" },
              letterSpacing: "0.12em",
            })}
          >
            {eyebrow}
          </div>
        )}
        <h1
          className={css({
            textStyle: "cond",
            fontSize: { base: "var(--band-m)", lg: "var(--band-pc)" },
            lineHeight: "0.95",
            overflowWrap: "anywhere",
            wordBreak: "auto-phrase",
          })}
          style={
            {
              "--band-m": `${size.mobile}px`,
              "--band-pc": `${size.pc}px`,
            } as React.CSSProperties
          }
        >
          {title}
        </h1>
        {sub && (
          <div
            className={css({
              fontWeight: "bold",
              fontSize: { base: "15px", lg: "lg" },
            })}
          >
            {sub}
          </div>
        )}
      </div>
      {art && (
        <>
          <HandArt
            art="cheers"
            rim
            foam
            sparks
            moon
            width={120}
            css={css.raw(
              {
                position: "absolute",
                top: "18px",
                right: "2.5",
                display: { lg: "none" },
              },
              !size.mobileOneLine && { display: "none" },
            )}
          />
          <HandArt
            art="cheers"
            rim
            foam
            sparks
            moon
            width={180}
            strokeWidth={1.6}
            css={css.raw({
              display: { base: "none", lg: "block" },
              flexShrink: "0",
            })}
          />
        </>
      )}
    </header>
  );
}

/**
 * 帯の下の本文。モバイルは aside（パネル・半券）を帯に重ねて先に、main をその下に。
 * PC は main を左、aside を右に並べ、aside を帯に少し重ねる
 */
export function InviteBody({
  aside,
  main,
  lift = true,
  asideWidth = 400,
  mainFirstOnMobile = false,
}: {
  aside: React.ReactNode;
  main?: React.ReactNode;
  lift?: boolean;
  asideWidth?: number;
  /** モバイルで main を先に出す（終演後など、帯に重ねない画面） */
  mainFirstOnMobile?: boolean;
}) {
  return (
    <div
      className={css({
        display: { base: "flex", lg: "grid" },
        flexDirection: "column",
        gridTemplateColumns: { lg: "minmax(0, 1fr) var(--aside)" },
        alignItems: { lg: "flex-start" },
        gap: { lg: "12" },
        px: { lg: "16" },
        py: { lg: "10" },
      })}
      style={{ "--aside": `${asideWidth}px` } as React.CSSProperties}
    >
      <div
        className={css(
          {
            position: "relative",
            zIndex: "1",
            display: "flex",
            flexDirection: "column",
            gap: "4",
            px: { base: "22px", lg: "0" },
            gridColumnStart: { lg: "2" },
            gridRowStart: { lg: "1" },
          },
          lift
            ? { mt: { base: "-11", lg: "-20" } }
            : { pt: { base: "5", lg: "0" } },
          mainFirstOnMobile && { order: { base: "2", lg: "0" } },
        )}
      >
        {aside}
      </div>
      {main && (
        <div
          className={css({
            display: "flex",
            minW: "0",
            flexDirection: "column",
            gap: "3.5",
            px: "22px",
            pt: "5",
            gridColumnStart: { lg: "1" },
            gridRowStart: { lg: "1" },
            p: { lg: "0" },
          })}
        >
          {main}
        </div>
      )}
    </div>
  );
}

/** 券の地のパネル（.lv-panel） */
export function InvitePanel({
  raised = false,
  css: cssProp,
  children,
  ...props
}: React.ComponentProps<"section"> & {
  css?: SystemStyleObject;
  raised?: boolean;
}) {
  return (
    <section
      className={css(
        {
          display: "flex",
          flexDirection: "column",
          gap: "3",
          borderRadius: "lg",
          bg: "ticket",
          p: { base: "18px" },
        },
        raised && { shadow: "0 2px 0 rgba(43,34,32,0.12)", p: { lg: "22px" } },
        cssProp,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

/** パネル内の「見出し ・ 値」の行（.lv-row.lv-sp） */
export function InviteRow({
  label,
  children,
  css: cssProp,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  css?: SystemStyleObject;
}) {
  return (
    <div
      className={css(
        {
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "3",
        },
        cssProp,
      )}
    >
      <span
        className={css({ flexShrink: "0", fontSize: "13px", color: "ink2" })}
      >
        {label}
      </span>
      <span
        className={css({ minW: "0", textAlign: "right", fontSize: "13px" })}
      >
        {children}
      </span>
    </div>
  );
}

/** 点線の区切り（.lv-dot） */
export const dottedTop = css.raw({
  borderTopWidth: "1.5px",
  borderStyle: "dotted",
  borderColor: "rule",
  pt: "3",
});

/** Google マップの検索 URL。地図は持たず、慣れた地図アプリへ渡す */
export function mapUrl(venue: string, address: string | null): string {
  const query = address ? `${venue} ${address}` : venue;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function MapLink({
  venue,
  address,
  children = "地図",
}: {
  venue: string;
  address: string | null;
  children?: React.ReactNode;
}) {
  return (
    <a
      href={mapUrl(venue, address)}
      target="_blank"
      rel="noopener noreferrer"
      className={css({
        whiteSpace: "nowrap",
        fontSize: "13px",
        color: "ink",
        textDecorationLine: "underline",
        textUnderlineOffset: "3px",
      })}
    >
      {children}
    </a>
  );
}

/** 文中のリンク（.lv-link）。Link や button に当てる */
export const inviteLinkStyle = css.raw({
  whiteSpace: "nowrap",
  fontSize: "13px",
  color: "ink",
  textDecorationLine: "underline",
  textUnderlineOffset: "3px",
  _focusVisible: { outline: "none", ring: "outside" },
});
