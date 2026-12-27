import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/** 帯の上の棒（ワインの地に券の色を薄く） */
const onBand = css.raw({ bg: "ticket/25" });

/** パネルの「見出し ・ 値」の 1 行（InviteRow） */
function RowSkeleton({ value }: { value: SystemStyleObject }) {
  return (
    <div
      className={css({
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
        fontSize: "13px",
      })}
    >
      <TextBone css={css.raw({ w: "10" })} />
      <TextBone css={value} />
    </div>
  );
}

/**
 * 招待状の読み込み中。いちばん多い回答前（BeforeView）の形にする。
 * 帯（題名は 2 行・PC は 1 行の大きさ）、帯に重なる出欠のパネルと支払いの案内、
 * その下（PC は左）に日時・会場とプログラム。スピナーで埋めない
 */
export function InvitationSkeleton() {
  return (
    <LoadingRegion subject="招待状">
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "1.5",
          bg: "wine",
          px: { base: "6", lg: "16" },
          pt: "8",
          pb: "62px",
          py: { lg: "7" },
        })}
      >
        <TextBone
          text={css.raw({ fontSize: { base: "11px", lg: "xs" } })}
          css={css.raw({ w: "40" }, onBand)}
        />
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            textStyle: "cond",
            fontSize: { base: "57px", lg: "72px" },
            lineHeight: "0.95",
          })}
        >
          <TextBone
            css={css.raw({ w: { base: "full", lg: "600px" } }, onBand)}
          />
          <TextBone
            text={css.raw({ display: { lg: "none" } })}
            css={css.raw({ w: "66.6667%" }, onBand)}
          />
        </div>
        <TextBone
          text={css.raw({
            fontWeight: "bold",
            fontSize: { base: "15px", lg: "lg" },
          })}
          css={css.raw({ w: "48" }, onBand)}
        />
      </div>
      <div
        className={css({
          display: { base: "flex", lg: "grid" },
          flexDirection: "column",
          gridTemplateColumns: { lg: "minmax(0, 1fr) 400px" },
          alignItems: { lg: "flex-start" },
          gap: { lg: "12" },
          px: { lg: "16" },
          py: { lg: "10" },
        })}
      >
        <div
          className={css({
            position: "relative",
            zIndex: "1",
            mt: { base: "-11", lg: "-20" },
            display: "flex",
            flexDirection: "column",
            gap: "4",
            px: { base: "22px", lg: "0" },
            gridColumnStart: { lg: "2" },
            gridRowStart: { lg: "1" },
          })}
        >
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "3",
              borderRadius: "lg",
              bg: "ticket",
              p: { base: "18px", lg: "22px" },
              shadow: "0 2px 0 rgba(43,34,32,0.12)",
            })}
          >
            <div
              className={css({
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
              })}
            >
              <TextBone
                text={css.raw({
                  fontWeight: "bold",
                  fontSize: { base: "17px", lg: "lg" },
                })}
                css={css.raw({ w: "44" })}
              />
              <Bone css={css.raw({ h: "5", w: "20", borderRadius: "0" })} />
            </div>
            <div
              className={css({
                display: { base: "flex", lg: "none" },
                flexDirection: "column",
                gap: "1",
              })}
            >
              <RowSkeleton value={css.raw({ w: "52" })} />
              <RowSkeleton value={css.raw({ w: "40" })} />
            </div>
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "1",
              })}
            >
              <RowSkeleton value={css.raw({ w: "20" })} />
              <RowSkeleton value={css.raw({ w: "44" })} />
            </div>
            <Bone css={css.raw({ h: "46px", w: "full", borderRadius: "md" })} />
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                fontSize: "xs",
              })}
            >
              <TextBone css={css.raw({ w: "full" })} />
              <TextBone
                css={css.raw({ w: "33.3333%", display: { lg: "none" } })}
              />
            </div>
          </div>
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              borderRadius: "lg",
              bg: "ticket",
              px: "3.5",
              py: "3",
              fontSize: "13px",
            })}
          >
            <TextBone css={css.raw({ w: "28" })} />
            <TextBone css={css.raw({ w: "60" })} />
          </div>
        </div>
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
          <div
            className={css({
              display: { base: "none", lg: "flex" },
              flexWrap: "wrap",
              gapX: "7",
              gapY: "3",
            })}
          >
            {["date", "open"].map((key) => (
              <div
                key={key}
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.5",
                })}
              >
                <Bone css={css.raw({ h: "5", w: "12", borderRadius: "0" })} />
                <TextBone
                  text={css.raw({ fontSize: "base" })}
                  css={css.raw({ w: "28" })}
                />
              </div>
            ))}
            <div
              className={css({
                display: "flex",
                flexBasis: "100%",
                flexDirection: "column",
                gap: "0.5",
              })}
            >
              <Bone css={css.raw({ h: "5", w: "12", borderRadius: "0" })} />
              <TextBone
                text={css.raw({ fontSize: "15px" })}
                css={css.raw({ w: "420px" })}
              />
            </div>
          </div>
          <div className={css({ display: "flex", flexDirection: "column" })}>
            <Bone
              css={css.raw({
                h: "5",
                w: "16",
                borderRadius: "0",
                display: { lg: "none" },
              })}
            />
            <TextBone
              text={css.raw({
                textStyle: "cond",
                fontSize: { base: "38px", lg: "40px" },
              })}
              css={css.raw({ w: "36" })}
            />
            {[
              { key: "a", w: css.raw({ w: "24" }) },
              { key: "b", w: css.raw({ w: "32" }) },
              { key: "c", w: css.raw({ w: "20" }) },
              { key: "d", w: css.raw({ w: "16" }) },
            ].map(({ key, w }) => (
              <div
                key={key}
                className={css({
                  display: "grid",
                  gridTemplateColumns: "54px minmax(0, 1fr)",
                  alignItems: "flex-start",
                  gap: "3",
                  borderColor: "rule",
                  borderBottomWidth: "1.5px",
                  borderStyle: "dotted",
                  py: "3",
                  lineHeight: "1.5",
                  _last: { borderBottomWidth: "0" },
                })}
              >
                <TextBone
                  text={css.raw({ fontSize: "sm" })}
                  css={css.raw({ w: "10" })}
                />
                <span
                  className={css({ display: "flex", flexDirection: "column" })}
                >
                  <TextBone text={css.raw({ fontWeight: "bold" })} css={w} />
                  <TextBone
                    text={css.raw({ fontSize: "xs" })}
                    css={css.raw({ w: "24" })}
                  />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
