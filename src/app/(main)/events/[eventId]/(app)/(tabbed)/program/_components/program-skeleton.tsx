import {
  PageBody,
  PageHeadSkeleton,
  surfaceStyle,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { css } from "@/styled-system/css";

/** ProgramList の並べ替えできる行と同じ列（つまみ・時刻・所要・種別・曲目・出演） */
const rowGrid = css.raw({
  display: "grid",
  gridTemplateColumns: {
    base: "22px 52px minmax(0, 1fr)",
    md: "22px 60px 64px 76px minmax(0, 1fr) minmax(0, 200px)",
  },
  alignItems: "center",
  gapX: "2",
});

/** 行ごとの曲名の幅と、モバイルで 2 段目（出演者・所要）を持つか */
const ROWS = [
  { key: "greeting", title: css.raw({ w: "16" }), sub: false },
  { key: "piece-1", title: css.raw({ w: "32" }), sub: true },
  { key: "piece-2", title: css.raw({ w: "20" }), sub: true },
  { key: "intermission", title: css.raw({ w: "16" }), sub: false },
  { key: "piece-3", title: css.raw({ w: "28" }), sub: true },
];

/**
 * プログラムの骨格。ProgramView と同じく、見出しの右に「招待状に表示」（PC）と主操作、
 * モバイルは見出しの下に「招待状に表示」の行、その下に当日の順の一覧（PC は列見出し付きの表）と所要の合計
 */
export function ProgramSkeleton() {
  return (
    <LoadingRegion subject="演目">
      <PageBody>
        <PageHeadSkeleton
          eyebrowWidth={css.raw({ w: "16" })}
          titleWidth={css.raw({ w: { base: "24", md: "28" } })}
          action={
            <>
              <span
                className={css({
                  display: { base: "none", md: "flex" },
                  alignItems: "center",
                  gap: "2.5",
                })}
              >
                <TextBone
                  text={css.raw({ fontSize: "13px" })}
                  css={css.raw({ w: "20" })}
                />
                <Bone
                  css={css.raw({ h: "26px", w: "11", borderRadius: "full" })}
                />
              </span>
              <Bone
                css={css.raw({
                  h: { base: "9", md: "11" },
                  w: { base: "89px", md: "106px" },
                  borderRadius: "md",
                })}
              />
            </>
          }
        />
        <div
          className={css({
            display: { base: "flex", md: "none" },
            alignItems: "center",
            justifyContent: "space-between",
          })}
        >
          <TextBone
            text={css.raw({ fontSize: "13px" })}
            css={css.raw({ w: "20" })}
          />
          <Bone css={css.raw({ h: "26px", w: "11", borderRadius: "full" })} />
        </div>
        <div
          className={css(surfaceStyle, {
            px: "3.5",
            py: "1",
            bg: { md: "transparent" },
            p: { md: "0" },
            fontSize: { md: "13px" },
          })}
        >
          <div
            className={css(rowGrid, {
              display: { base: "none", md: "grid" },
              borderColor: "line",
              borderBottomWidth: "1.5px",
              px: "2",
              py: "2",
              fontSize: "xs",
            })}
          >
            <span />
            <TextBone css={css.raw({ w: "7" })} />
            <TextBone css={css.raw({ ml: "auto", w: "7" })} />
            <TextBone css={css.raw({ w: "7" })} />
            <TextBone css={css.raw({ w: "20" })} />
            <TextBone css={css.raw({ w: "7" })} />
          </div>
          {ROWS.map((row) => (
            <div
              key={row.key}
              className={css(rowGrid, {
                borderColor: "rule",
                borderBottomWidth: "1px",
                py: "11px",
                _last: { borderBottomWidth: { base: "0", md: "1px" } },
                px: { md: "2" },
              })}
            >
              <Bone
                css={css.raw({ h: "3", w: "2.5", justifySelf: "center" })}
              />
              <TextBone
                text={css.raw({ fontSize: { base: "xs", md: "13px" } })}
                css={css.raw({ w: "10" })}
              />
              <TextBone
                text={css.raw({
                  display: { base: "none", md: "flex" },
                  justifyContent: "flex-end",
                })}
                css={css.raw({ w: "8" })}
              />
              <Bone
                css={css.raw({
                  display: { base: "none", md: "block" },
                  h: "5",
                  w: "10",
                })}
              />
              <span
                className={css({ display: "flex", flexDirection: "column" })}
              >
                <TextBone
                  text={css.raw({ fontSize: { base: "base", md: "13px" } })}
                  css={row.title}
                />
                {row.sub && (
                  <TextBone
                    text={css.raw({ fontSize: "xs", display: { md: "none" } })}
                    css={css.raw({ w: "24" })}
                  />
                )}
              </span>
              <TextBone
                text={css.raw({ display: { base: "none", md: "flex" } })}
                css={css.raw(row.sub ? { w: "16" } : { w: "0" })}
              />
            </div>
          ))}
        </div>
        <div
          className={css({
            display: "flex",
            flexDirection: { base: "column", md: "row" },
            gap: "1",
            fontSize: "xs",
            justifyContent: { md: "space-between" },
          })}
        >
          <TextBone css={css.raw({ w: "24" })} />
          <TextBone css={css.raw({ w: "72" })} />
        </div>
      </PageBody>
    </LoadingRegion>
  );
}
