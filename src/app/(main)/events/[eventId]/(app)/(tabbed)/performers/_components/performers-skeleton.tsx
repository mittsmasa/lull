import {
  eyebrowStyle,
  PageBody,
  PageHeadSkeleton,
  surfaceStyle,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { css } from "@/styled-system/css";

/** 参加済みの行（名前の幅と、操作の骨格を持つか） */
const ON_STAGE = [
  { key: "organizer", name: css.raw({ w: "20" }), action: false },
  { key: "performer-1", name: css.raw({ w: "16" }), action: true },
  { key: "performer-2", name: css.raw({ w: "16" }), action: true },
];

const mobileRow = css.raw({
  display: "flex",
  minH: "52px",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "2.5",
  borderColor: "rule",
  borderBottomWidth: "1px",
  borderStyle: "dotted",
  py: "2",
  _last: { borderBottomWidth: "0" },
});

/**
 * 出演者の骨格。PerformersView と同じく、モバイルは On stage と Invited の 2 つのまとまり、
 * PC は列見出し付きの表と、その下の「出演者を招く」欄
 */
export function PerformersSkeleton() {
  return (
    <LoadingRegion subject="出演者">
      <PageBody>
        <PageHeadSkeleton
          eyebrowWidth={css.raw({ w: "24" })}
          titleWidth={css.raw({ w: { base: "14", md: "72px" } })}
          action={
            <Bone
              css={css.raw({
                h: { base: "9", md: "11" },
                w: { base: "102px", md: "120px" },
                borderRadius: "md",
              })}
            />
          }
        />

        <div
          className={css({
            display: { base: "flex", md: "none" },
            flexDirection: "column",
            gap: "2",
          })}
        >
          <TextBone text={eyebrowStyle} css={css.raw({ w: "24" })} />
          <div className={css(surfaceStyle, { px: "3.5", py: "1" })}>
            {ON_STAGE.map((row) => (
              <div key={row.key} className={css(mobileRow)}>
                <TextBone css={row.name} />
                <TextBone
                  text={css.raw({ fontSize: "13px" })}
                  css={css.raw({ w: "16" })}
                />
              </div>
            ))}
          </div>
          <TextBone
            text={css.raw(eyebrowStyle, { mt: "1.5" })}
            css={css.raw({ w: "14" })}
          />
          <div className={css(surfaceStyle, { px: "3.5", py: "1" })}>
            <div className={css(mobileRow)}>
              <TextBone css={css.raw({ w: "28" })} />
              <Bone css={css.raw({ h: "9", w: "24", borderRadius: "md" })} />
            </div>
          </div>
        </div>

        <div
          className={css({
            display: { base: "none", md: "flex" },
            flexDirection: "column",
            fontSize: "13px",
          })}
        >
          <div
            className={css({
              display: "grid",
              gridTemplateColumns: "36% 18% 6% 1fr",
              borderColor: "line",
              borderBottomWidth: "1.5px",
              px: "2",
              py: "2",
              fontSize: "xs",
            })}
          >
            <TextBone css={css.raw({ w: "7" })} />
            <TextBone css={css.raw({ w: "7" })} />
            <TextBone css={css.raw({ w: "7" })} />
          </div>
          {[
            ...ON_STAGE,
            { key: "invited", name: css.raw({ w: "14" }), action: true },
          ].map((row) => (
            <div
              key={row.key}
              className={css({
                display: "grid",
                gridTemplateColumns: "36% 18% 6% 1fr",
                alignItems: "center",
                borderColor: "rule",
                borderBottomWidth: "1px",
                px: "2",
                py: "11px",
              })}
            >
              <TextBone css={row.name} />
              <TextBone css={css.raw({ w: "7" })} />
              <TextBone
                text={css.raw({ justifyContent: "flex-end" })}
                css={css.raw({ w: "3" })}
              />
              {row.action ? (
                <Bone
                  css={css.raw({
                    h: "9",
                    w: "9",
                    justifySelf: "flex-end",
                    borderRadius: "md",
                  })}
                />
              ) : (
                <TextBone
                  text={css.raw({ justifyContent: "flex-end" })}
                  css={css.raw({ w: "16" })}
                />
              )}
            </div>
          ))}
        </div>

        <div
          className={css(surfaceStyle, {
            display: { base: "none", md: "flex" },
            w: "full",
            maxW: "540px",
            flexDirection: "column",
            gap: "2.5",
            p: "4",
          })}
        >
          <TextBone
            text={css.raw({ fontWeight: "bold", fontSize: "base" })}
            css={css.raw({ w: "24" })}
          />
          <TextBone
            text={css.raw({ fontSize: "sm" })}
            css={css.raw({ w: "28" })}
          />
          <div className={css({ display: "flex", gap: "2.5" })}>
            <Bone css={css.raw({ h: "11", flex: "1", borderRadius: "md" })} />
            <Bone css={css.raw({ h: "11", w: "176px", borderRadius: "md" })} />
          </div>
          <TextBone
            text={css.raw({ fontSize: "xs" })}
            css={css.raw({ w: "80" })}
          />
        </div>
      </PageBody>
    </LoadingRegion>
  );
}
