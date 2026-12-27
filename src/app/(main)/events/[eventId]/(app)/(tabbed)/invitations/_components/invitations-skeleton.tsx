import {
  eyebrowStyle,
  PageBody,
  PageHeadSkeleton,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { css } from "@/styled-system/css";

/** 絞り込みのチップと発行者のメニューの幅（出席・欠席は PC だけ） */
const CHIPS = [
  { key: "all", w: css.raw({ w: "74px" }) },
  { key: "pending", w: css.raw({ w: "75px" }) },
  {
    key: "accepted",
    w: css.raw({ display: { base: "none", md: "block" }, w: "61px" }),
  },
  {
    key: "declined",
    w: css.raw({ display: { base: "none", md: "block" }, w: "60px" }),
  },
  { key: "unpaid", w: css.raw({ w: "75px" }) },
  { key: "refund", w: css.raw({ w: "88px" }) },
  { key: "issuer", w: css.raw({ w: "99px" }) },
];

/** 行ごとの宛名の幅と、未回答（PC はリンクのコピーのボタン）か */
const ROWS = [
  { key: "a", name: css.raw({ w: "28" }), pending: false },
  { key: "b", name: css.raw({ w: "20" }), pending: true },
  { key: "c", name: css.raw({ w: "14" }), pending: false },
  { key: "d", name: css.raw({ w: "20" }), pending: false },
  { key: "e", name: css.raw({ w: "16" }), pending: true },
  { key: "f", name: css.raw({ w: "16" }), pending: false },
];

/** InvitationTable の列（宛名・発行・出欠・人数・懇親会・請求・受領・印と操作） */
const tableGrid = css.raw({
  display: "grid",
  gridTemplateColumns: "22% 12.5% 13% 5.5% 8.5% 9.5% 6.5% minmax(0, 1fr)",
  alignItems: "center",
});

/** 招待一覧の本文。見出し・集計・絞り込み・一覧（モバイルは 2 段の行、PC は表） */
function InvitationsBody() {
  return (
    <PageBody>
      <PageHeadSkeleton
        eyebrowWidth={css.raw({ w: "24" })}
        titleWidth={css.raw({ w: { base: "10", md: "12" } })}
        action={
          <Bone
            css={css.raw({
              h: { base: "9", md: "11" },
              w: { base: "89px", md: "106px" },
              borderRadius: "md",
            })}
          />
        }
      />
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          borderRadius: "lg",
          bg: { base: "ticket", md: "paper" },
          px: "3.5",
          py: "3",
          fontSize: "13px",
        })}
      >
        <TextBone css={css.raw({ w: { base: "full", md: "420px" } })} />
        <TextBone
          text={css.raw({ display: { md: "none" } })}
          css={css.raw({ w: "50%" })}
        />
      </div>
      <div
        className={css({
          display: "flex",
          flexDirection: { base: "column", md: "row" },
          gap: "2.5",
          alignItems: { md: "center" },
          justifyContent: { md: "space-between" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "1.5",
          })}
        >
          {CHIPS.map(({ key, w }) => (
            <Bone
              key={key}
              css={css.raw({ h: "8", borderRadius: "full" }, w)}
            />
          ))}
        </div>
        <Bone
          css={css.raw({
            h: "11",
            w: { base: "full", md: "220px" },
            borderRadius: "md",
          })}
        />
      </div>

      <div
        className={css({
          display: { base: "flex", md: "none" },
          flexDirection: "column",
        })}
      >
        {ROWS.map((row) => (
          <div
            key={row.key}
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "1",
              borderColor: "rule",
              borderBottomWidth: "1px",
              py: "3",
            })}
          >
            <div
              className={css({
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "2.5",
              })}
            >
              <TextBone
                text={css.raw({ fontWeight: "bold", fontSize: "base" })}
                css={row.name}
              />
              <Bone
                css={css.raw({ h: "22px", w: "11", borderRadius: "full" })}
              />
            </div>
            <div
              className={css({
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "2.5",
              })}
            >
              <TextBone
                text={css.raw({ fontSize: "xs" })}
                css={css.raw({ w: "36" })}
              />
              {!row.pending && (
                <Bone
                  css={css.raw({ h: "22px", w: "28", borderRadius: "sm" })}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      <div
        className={css({
          display: { base: "none", md: "flex" },
          flexDirection: "column",
          fontSize: "13px",
        })}
      >
        <div
          className={css(tableGrid, {
            borderColor: "line",
            borderBottomWidth: "1.5px",
            px: "2",
            py: "2",
            fontSize: "xs",
          })}
        >
          <TextBone css={css.raw({ w: "16" })} />
          <TextBone css={css.raw({ w: "7" })} />
          <TextBone css={css.raw({ w: "7" })} />
          {[0, 1, 2, 3].map((i) => (
            <TextBone
              key={i}
              text={css.raw({ justifyContent: "flex-end" })}
              css={css.raw({ w: "7" })}
            />
          ))}
        </div>
        {ROWS.map((row) => (
          <div
            key={row.key}
            className={css(tableGrid, {
              borderColor: "rule",
              borderBottomWidth: "1px",
              px: "2",
              py: "11px",
            })}
          >
            <TextBone css={row.name} />
            <TextBone css={css.raw({ w: "16" })} />
            <Bone css={css.raw({ h: "22px", w: "11", borderRadius: "full" })} />
            {[0, 1, 2, 3].map((j) => (
              <TextBone
                key={j}
                text={css.raw({ justifyContent: "flex-end" })}
                css={css.raw({ w: "6" })}
              />
            ))}
            {row.pending ? (
              <Bone
                css={css.raw({
                  ml: "2",
                  h: "9",
                  w: "114px",
                  borderRadius: "md",
                })}
              />
            ) : (
              <Bone
                css={css.raw({
                  ml: "2",
                  h: "22px",
                  w: "16",
                  borderRadius: "sm",
                })}
              />
            )}
          </div>
        ))}
      </div>
    </PageBody>
  );
}

/** 招待一覧の骨格 */
export function InvitationsSkeleton() {
  return (
    <LoadingRegion subject="招待">
      <InvitationsBody />
    </LoadingRegion>
  );
}

/**
 * 招待の詳細の骨格。InvitationDetailSheet と同じく、一覧の上にパネル
 * （モバイルは全画面、PC は右の 480px）を重ねる。パネルの中は見出し・宛名・
 * 来場する人・お金・下端の操作の順
 */
export function InvitationDetailSkeleton() {
  return (
    // 骨格の領域はフェードで重なりの文脈を作るので、領域ごと下のタブ（z-40）より上に置く
    <LoadingRegion
      subject="招待の詳細"
      css={css.raw({ position: "relative", zIndex: "50" })}
    >
      <InvitationsBody />
      <div
        className={css({
          position: "fixed",
          inset: "0",
          zIndex: "50",
          bg: "ink/40",
        })}
      />
      <div
        className={css({
          position: "fixed",
          insetY: "0",
          right: "0",
          zIndex: "50",
          display: "flex",
          w: "full",
          flexDirection: "column",
          bg: "ticket",
          shadow: "-1px 0 0 var(--l-rule)",
          maxW: { sm: "480px" },
        })}
      >
        <div
          className={css({
            display: { base: "grid", md: "flex" },
            minH: "14",
            gridTemplateColumns: "72px 1fr 72px",
            alignItems: "center",
            gap: "2.5",
            px: "18px",
            py: "2.5",
          })}
        >
          <TextBone
            text={css.raw({
              fontSize: "13px",
              order: { md: "3" },
              ml: { md: "auto" },
            })}
            css={css.raw({ w: { base: "7", md: "10" } })}
          />
          <TextBone
            text={css.raw({
              justifyContent: "center",
              fontSize: "15px",
              order: { md: "1" },
            })}
            css={css.raw({ w: { base: "8", md: "36" } })}
          />
          <Bone
            css={css.raw({
              display: { base: "none", md: "block" },
              h: "22px",
              w: "11",
              borderRadius: "full",
              order: { md: "2" },
            })}
          />
        </div>
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "2",
            px: "18px",
            pb: "3.5",
          })}
        >
          <div
            className={css({
              display: { base: "flex", md: "none" },
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "2.5",
            })}
          >
            <TextBone
              text={css.raw({
                fontWeight: "bold",
                fontSize: "19px",
                lineHeight: "1.375",
              })}
              css={css.raw({ w: "40" })}
            />
            <Bone css={css.raw({ h: "22px", w: "11", borderRadius: "full" })} />
          </div>
          <TextBone
            text={css.raw({ fontSize: "xs" })}
            css={css.raw({ w: "48" })}
          />
          <Bone
            css={css.raw({
              display: { base: "none", md: "block" },
              h: "9",
              w: "114px",
              borderRadius: "md",
            })}
          />
        </div>
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "2",
            borderColor: "rule",
            borderTopWidth: "1px",
            px: "18px",
            py: "3.5",
          })}
        >
          <TextBone text={eyebrowStyle} css={css.raw({ w: "20" })} />
          {[
            { key: "a", w: css.raw({ w: "28" }) },
            { key: "b", w: css.raw({ w: "16" }) },
          ].map(({ key, w }) => (
            <div
              key={key}
              className={css({
                display: "flex",
                minH: "10",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "2.5",
                borderColor: "rule",
                borderBottomWidth: "1px",
                borderStyle: "dotted",
                py: "1.5",
                _last: { borderBottomWidth: "0" },
              })}
            >
              <TextBone text={css.raw({ fontSize: "sm" })} css={w} />
              <Bone
                css={css.raw({ h: "22px", w: "24", borderRadius: "full" })}
              />
            </div>
          ))}
        </div>
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "2",
            borderColor: "rule",
            borderTopWidth: "1px",
            px: "18px",
            py: "3.5",
          })}
        >
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            })}
          >
            <TextBone text={eyebrowStyle} css={css.raw({ w: "14" })} />
            <Bone css={css.raw({ h: "22px", w: "28", borderRadius: "sm" })} />
          </div>
          <div
            className={css({
              display: "flex",
              justifyContent: "space-between",
              gap: "3",
              fontSize: "xs",
            })}
          >
            <TextBone css={css.raw({ w: "60" })} />
            <TextBone css={css.raw({ w: "14" })} />
          </div>
          <div
            className={css({
              display: "flex",
              justifyContent: "space-between",
              gap: "3",
            })}
          >
            <TextBone css={css.raw({ w: "12" })} />
            <TextBone css={css.raw({ w: "20" })} />
          </div>
          <Bone css={css.raw({ h: "11", w: "full", borderRadius: "md" })} />
        </div>
        <div
          className={css({
            mt: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "2.5",
            borderColor: "rule",
            borderTopWidth: "1px",
            px: "18px",
            pt: "3.5",
            pb: "7",
          })}
        >
          <div
            className={css({
              display: "flex",
              flexDirection: { base: "column", md: "row" },
              gap: "2.5",
            })}
          >
            <Bone
              css={css.raw({
                h: "11",
                w: "full",
                borderRadius: "md",
                display: { md: "none" },
              })}
            />
            <Bone
              css={css.raw({
                h: "11",
                w: { base: "full", md: "160px" },
                borderRadius: "md",
              })}
            />
            <Bone
              css={css.raw({
                h: "11",
                w: { base: "full", md: "104px" },
                borderRadius: "md",
              })}
            />
          </div>
          <TextBone
            text={css.raw({ fontSize: "xs" })}
            css={css.raw({ w: "72" })}
          />
        </div>
      </div>
    </LoadingRegion>
  );
}
