import Link from "next/link";
import { Fragment } from "react";
import { HandArt } from "@/components/lull/hand-art";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Button } from "@/components/ui/button";
import { formatDateJa } from "@/lib/format";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 出演者の参加ページ（P1）の部品。寸法はキャンバスの lull-invite.css（.lv-*）に合わせる。
 * このページだけで使う。
 */

/** ページ全体の地（紙） */
export function JoinShell({ children }: { children: React.ReactNode }) {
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
 * ワインの帯。大きな文字は画面ごとの固定の言葉「On stage」、その下に会の名前。
 * - tall: 未ログイン。帯の下に半券を重ねる
 * - short: ログイン済み。帯の下にパネルを重ねる
 * - closed: 発表会が終了。帯に何も重ねない
 */
export function JoinBand({
  eventName,
  eyebrow,
  variant,
}: {
  eventName: string;
  /** 配列なら「・」でつなぎ、要素の途中では折り返さない */
  eyebrow?: string | readonly string[];
  variant: "tall" | "short" | "closed";
}) {
  const eyebrowParts = typeof eyebrow === "string" ? [eyebrow] : eyebrow;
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
          pt: "max(2rem, env(safe-area-inset-top))",
          color: "ticket",
        },
        variant === "tall" && { pb: "62px" },
        variant === "short" && { pb: "54px" },
        variant === "closed" && { pb: "7" },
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
          gap: { base: "1.5", lg: "1" },
        })}
      >
        {eyebrowParts && eyebrowParts.length > 0 && (
          <p
            className={css(
              {
                textStyle: "num",
                fontSize: { base: "11px", lg: "xs" },
                letterSpacing: "0.12em",
              },
              variant !== "closed" && { pr: { base: "28", lg: "0" } },
            )}
          >
            {eyebrowParts.map((part, i) => (
              <Fragment key={part}>
                {i > 0 && " ・ "}
                {/* 「森 由紀さんから」が「から」だけ次の行に落ちないように */}
                <span className={css({ display: "inline-block" })}>{part}</span>
              </Fragment>
            ))}
          </p>
        )}
        <p
          className={css(
            { textStyle: "cond" },
            variant === "tall" && { fontSize: { base: "76px", lg: "96px" } },
            variant === "short" && { fontSize: { base: "56px", lg: "72px" } },
            variant === "closed" && { fontSize: { base: "52px", lg: "72px" } },
          )}
        >
          On stage
        </p>
        <h1
          className={css(
            { fontWeight: "bold", overflowWrap: "anywhere" },
            variant === "tall"
              ? { fontSize: { base: "15px", lg: "lg" } }
              : { fontSize: { base: "sm", lg: "base" } },
          )}
        >
          {eventName}
        </h1>
      </div>
      {variant === "tall" && (
        <>
          <HandArt
            art="piano"
            pedal
            lid
            width={110}
            strokeWidth={1.7}
            css={css.raw({
              position: "absolute",
              top: "18px",
              right: "3",
              display: { lg: "none" },
            })}
          />
          <HandArt
            art="piano"
            pedal
            lid
            width={170}
            strokeWidth={1.4}
            css={css.raw({
              display: { base: "none", lg: "block" },
              flexShrink: "0",
            })}
          />
        </>
      )}
      {variant === "short" && (
        <HandArt
          art="piano"
          pedal
          lid
          width={70}
          strokeWidth={2}
          css={css.raw({
            position: { base: "absolute", lg: "static" },
            top: "18px",
            right: "4",
            flexShrink: { lg: "0" },
          })}
        />
      )}
    </header>
  );
}

/** 帯の下に重ねる本文。PC では中央に寄せる */
export function JoinOver({
  width,
  children,
}: {
  /** PC の幅。半券は 540、パネルは 440 */
  width: "ticket" | "panel";
  children: React.ReactNode;
}) {
  return (
    <div
      className={css(
        {
          position: "relative",
          zIndex: "1",
          mt: { base: "-11" },
          display: "flex",
          flexDirection: "column",
          gap: "4",
          px: { base: "22px" },
        },
        { mx: { lg: "auto" }, px: { lg: "0" } },
        width === "ticket"
          ? { mt: { lg: "-10" }, w: { lg: "540px" } }
          : { mt: { lg: "-6" }, w: { lg: "440px" } },
      )}
    >
      {children}
    </div>
  );
}

/** 半券の見出し（.lv-tab）と値 */
export function JoinTicketField({
  label,
  css: cssProp,
  children,
}: {
  label: string;
  css?: SystemStyleObject;
  children: React.ReactNode;
}) {
  return (
    <div
      className={css(
        { display: "flex", minW: "0", flexDirection: "column", gap: "1" },
        cssProp,
      )}
    >
      <span
        className={css({
          display: "inline-flex",
          h: "5",
          alignItems: "center",
          alignSelf: "flex-start",
          whiteSpace: "nowrap",
          bg: "wine",
          px: "2",
          textStyle: "num",
          fontSize: "10px",
          color: "ticket",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        })}
      >
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * 開けない状態（使用済み・無効・期限切れ）の本文。
 * 何が起きたか / なぜか / 次にどこへ行けるか（トップへ）を出す。
 * モバイルは紙の上にそのまま、PC は中央のカードにまとめる
 */
export function JoinUnavailable({
  tab,
  title,
  children,
  afterBand = false,
}: {
  /** 帯が無い画面の小さなラベル（Already used など） */
  tab?: string;
  title: string;
  children: React.ReactNode;
  /** 帯の下に置く（期限切れ） */
  afterBand?: boolean;
}) {
  return (
    <section
      className={css(
        { display: "flex", flexDirection: "column", gap: "3", px: "6" },
        afterBand ? { px: "22px", pt: "6" } : { pt: "14" },
        {
          mx: { lg: "auto" },
          w: { lg: "440px" },
          borderRadius: { lg: "lg" },
          bg: { lg: "ticket" },
          p: { lg: "22px" },
          shadow: { lg: "0 2px 0 rgba(43,34,32,0.12)" },
        },
        afterBand ? { mt: { lg: "10" } } : { mt: { lg: "24" } },
      )}
    >
      {tab && (
        <span
          className={css({
            display: "inline-flex",
            h: "5",
            alignItems: "center",
            alignSelf: "flex-start",
            whiteSpace: "nowrap",
            px: "2",
            textStyle: "num",
            fontSize: "10px",
            color: "ink2",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            shadow: "inset 0 0 0 1px var(--l-line)",
          })}
        >
          {tab}
        </span>
      )}
      {afterBand ? (
        <h2 className={css({ fontWeight: "bold", fontSize: "lg" })}>{title}</h2>
      ) : (
        <h1 className={css({ fontWeight: "bold", fontSize: "lg" })}>{title}</h1>
      )}
      <p className={css({ fontSize: "13px", color: "ink2" })}>{children}</p>
      <div className={css({ display: "flex", alignSelf: "flex-start" })}>
        <Button asChild variant="outline" size="tall">
          <Link href="/">トップへ</Link>
        </Button>
      </div>
    </section>
  );
}

/** 無効なリンク（取り消し・存在しない） */
export function JoinInvalid() {
  return (
    <JoinUnavailable tab="Invalid link" title="この招待リンクは無効です">
      リンクが取り消されたか、URL
      が途中で切れています。主催者に確認してください。
    </JoinUnavailable>
  );
}

/** 別の人が使ったリンク */
export function JoinUsed() {
  return (
    <JoinUnavailable
      tab="Already used"
      title="この招待リンクはすでに使われています"
    >
      招待リンクは 1 人につき 1
      本です。参加したい場合は、主催者に新しいリンクを頼んでください。
    </JoinUnavailable>
  );
}

/** 発表会が終わったあとのリンク */
export function JoinExpired({
  eventName,
  startDatetime,
}: {
  eventName: string;
  startDatetime: string;
}) {
  return (
    <>
      <JoinBand variant="closed" eyebrow="CLOSED" eventName={eventName} />
      <JoinUnavailable title="この招待リンクは期限切れです" afterBand>
        発表会は {formatDateJa(startDatetime)} に終わりました。
      </JoinUnavailable>
    </>
  );
}

/** 帯の上の棒（ワインの地に券の色を薄く） */
const onBand = css.raw({ bg: "ticket/25" });

/**
 * 読み込み中。いちばん多い未ログインの参加フォーム（JoinBand tall と半券）の形にする:
 * 帯の小見出し・On stage・会の名前、帯に重なる半券（日付・開演・会場、切り取り線、表示名）、
 * 参加のボタンと注記
 */
export function JoinSkeleton() {
  return (
    <LoadingRegion subject="出演者の招待">
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "1.5", lg: "1" },
          bg: "wine",
          px: { base: "6", lg: "16" },
          pt: "max(2rem, env(safe-area-inset-top))",
          pb: "62px",
          py: { lg: "7" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            fontSize: { base: "11px", lg: "xs" },
          })}
        >
          <TextBone css={css.raw({ w: { base: "32", lg: "72" } }, onBand)} />
          <TextBone
            text={css.raw({ display: { lg: "none" } })}
            css={css.raw({ w: "28" }, onBand)}
          />
        </div>
        <TextBone
          text={css.raw({
            textStyle: "cond",
            fontSize: { base: "76px", lg: "96px" },
          })}
          css={css.raw({ w: { base: "64", lg: "340px" } }, onBand)}
        />
        <TextBone
          text={css.raw({
            fontWeight: "bold",
            fontSize: { base: "15px", lg: "lg" },
          })}
          css={css.raw({ w: { base: "40", lg: "48" } }, onBand)}
        />
      </div>
      <JoinOver width="ticket">
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "4",
          })}
        >
          <Ticket raised>
            <div
              className={css({
                display: "grid",
                gridTemplateColumns: {
                  base: "repeat(2, minmax(0, 1fr))",
                  lg: "repeat(3, minmax(0, 1fr))",
                },
                gapX: "3",
                gapY: "2.5",
                px: "4",
                py: "3.5",
              })}
            >
              {[
                { key: "a", w: css.raw({ w: "16" }) },
                { key: "b", w: css.raw({ w: "24" }) },
              ].map(({ key, w }) => (
                <div
                  key={key}
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    gap: "1",
                  })}
                >
                  <Bone css={css.raw({ h: "5", w: "14", borderRadius: "0" })} />
                  <TextBone text={css.raw({ fontSize: "sm" })} css={w} />
                </div>
              ))}
              <div
                className={css({
                  gridColumn: {
                    base: "span 2 / span 2",
                    lg: "span 1 / span 1",
                  },
                  display: "flex",
                  flexDirection: "column",
                  gap: "1",
                })}
              >
                <Bone css={css.raw({ h: "5", w: "14", borderRadius: "0" })} />
                {/* PC は列が狭く、会場と住所はふつう 2 行に折り返す */}
                <div
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    fontSize: "13px",
                  })}
                >
                  <TextBone css={css.raw({ w: { base: "40", lg: "full" } })} />
                  <TextBone
                    text={css.raw({ display: { base: "none", lg: "flex" } })}
                    css={css.raw({ w: "6" })}
                  />
                </div>
                <div
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    fontSize: "xs",
                  })}
                >
                  <TextBone css={css.raw({ w: { base: "36", lg: "full" } })} />
                  <TextBone
                    text={css.raw({ display: { base: "none", lg: "flex" } })}
                    css={css.raw({ w: "3" })}
                  />
                </div>
                <TextBone
                  text={css.raw({ fontSize: "xs" })}
                  css={css.raw({ w: "28" })}
                />
              </div>
            </div>
            <TicketCut />
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "1",
                px: { base: "4", lg: "18px" },
                py: { base: "3.5", lg: "4" },
              })}
            >
              <TextBone
                text={css.raw({ fontSize: "13px" })}
                css={css.raw({ w: "24" })}
              />
              <Bone
                css={css.raw({ h: "46px", w: "full", borderRadius: "md" })}
              />
              <div
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  fontSize: "xs",
                })}
              >
                <TextBone css={css.raw({ w: { base: "full", lg: "96" } })} />
                <TextBone
                  text={css.raw({ display: { lg: "none" } })}
                  css={css.raw({ w: "24" })}
                />
              </div>
            </div>
          </Ticket>
          <Bone css={css.raw({ h: "46px", w: "full", borderRadius: "md" })} />
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              fontSize: "xs",
            })}
          >
            <TextBone css={css.raw({ w: { base: "full", lg: "96" } })} />
            <TextBone
              text={css.raw({ display: { lg: "none" } })}
              css={css.raw({ w: "16" })}
            />
          </div>
        </div>
      </JoinOver>
    </LoadingRegion>
  );
}
