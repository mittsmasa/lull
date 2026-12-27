import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { type RecentReply, selectRecentReplies } from "@/lib/event-home";
import {
  getEventDetail,
  getEventMembership,
  getEventStats,
} from "@/lib/queries/events";
import { getInvitationsByEventId } from "@/lib/queries/invitations";
import { requireSessionForRender } from "@/lib/session";
import { css } from "@/styled-system/css";
import { EventHome } from "../../_components/event-home";
import { eyebrowStyle, surfaceStyle } from "../../_components/page-parts";

/** M3 ホーム（段階ごと） */
export default function EventHomePage(props: PageProps<"/events/[eventId]">) {
  return (
    <PageTransition>
      <PageReveal fallback={<HomeSkeleton />}>
        <EventHomeContent params={props.params} />
      </PageReveal>
    </PageTransition>
  );
}

const RECENT_REPLY_LIMIT = 5;

async function EventHomeContent({
  params,
}: Pick<PageProps<"/events/[eventId]">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();

  const member = await getEventMembership(eventId, session.user.id);
  if (!member) notFound();

  const [event, stats] = await Promise.all([
    getEventDetail(eventId),
    getEventStats(eventId),
  ]);
  if (!event) notFound();

  // 最近の回答は公開中の PC だけに出す。出演者は自分が発行した分だけ（招待一覧と同じ範囲）
  let recentReplies: RecentReply[] = [];
  if (event.status === "published") {
    const invitations = await getInvitationsByEventId(eventId);
    recentReplies = selectRecentReplies(invitations, member, {
      limit: RECENT_REPLY_LIMIT,
      afterPartyEnabled: event.afterPartyEnabled,
    });
  }

  // 集計した時刻は「18:51 時点」として出す。要求ごとの時刻なので prerender から外す
  await connection();
  const fetchedAt = Date.now();

  return (
    <EventHome
      event={{
        id: event.id,
        name: event.name,
        status: event.status,
        startDatetime: event.startDatetime,
        venue: event.venue,
        totalSeats: event.totalSeats,
        attendanceFee: event.attendanceFee,
        afterPartyEnabled: event.afterPartyEnabled,
        afterPartyFee: event.afterPartyFee,
        showProgram: event.showProgram,
      }}
      role={member.role}
      stats={stats}
      recentReplies={recentReplies}
      fetchedAt={fetchedAt}
    />
  );
}

/** 段階の帯の丸の幅（済みの段階は ✓ の分だけ広い） */
const STAGE_WIDTHS = [
  { stage: "draft", w: css.raw({ w: "71px" }) },
  { stage: "published", w: css.raw({ w: "14" }) },
  { stage: "ongoing", w: css.raw({ w: "14" }) },
  { stage: "finished", w: css.raw({ w: "11" }) },
];

/**
 * ホームの骨格。いちばん多い「公開中・主催者」の EventHome と同じ並びにする:
 * 段階の帯（PC は右に段階のボタン 2 つ）、次にやること、モバイルの段階のボタン、
 * Guests / Seats / Money の 3 枚、PC の最近の回答
 */
function HomeSkeleton() {
  return (
    <LoadingRegion
      subject="ホーム"
      css={css.raw({
        display: "flex",
        flexDirection: "column",
        gap: { base: "3", md: "18px" },
        pb: "6",
        px: { md: "8" },
        py: { md: "6" },
      })}
    >
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "3",
          px: { base: "18px", md: "0" },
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
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "1",
              fontSize: { base: "xs", md: "13px" },
            })}
          >
            {STAGE_WIDTHS.map(({ stage, w }, i) => (
              <span
                key={stage}
                className={css({
                  display: "flex",
                  alignItems: "center",
                  gap: "1",
                })}
              >
                {i > 0 && (
                  <i
                    aria-hidden
                    className={css({
                      display: "block",
                      h: "1px",
                      w: "2.5",
                      bg: "line",
                    })}
                  />
                )}
                <Bone
                  css={css.raw(
                    { h: "calc(1lh + 6px)", borderRadius: "full" },
                    w,
                  )}
                />
              </span>
            ))}
          </div>
          <div
            className={css({
              display: { base: "none", md: "flex" },
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <Bone css={css.raw({ h: "11", w: "120px", borderRadius: "md" })} />
            <Bone css={css.raw({ h: "11", w: "120px", borderRadius: "md" })} />
          </div>
        </div>
        <div
          className={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            borderRadius: "10px",
            bg: { base: "ticket", md: "paper" },
            px: { base: "3.5", md: "5" },
            py: { base: "3", md: "4" },
          })}
        >
          <div
            className={css({
              display: "flex",
              minW: "0",
              flex: "1",
              flexDirection: "column",
            })}
          >
            <TextBone
              text={css.raw({ fontSize: "13px" })}
              css={css.raw({ w: "20" })}
            />
            <TextBone
              text={css.raw({ fontSize: { base: "15px", md: "lg" } })}
              css={css.raw({ w: { base: "40", md: "48" } })}
            />
            <TextBone
              text={css.raw({
                display: { base: "none", md: "flex" },
                fontSize: "13px",
              })}
              css={css.raw({ w: "80" })}
            />
          </div>
          <Bone
            css={css.raw({
              h: { base: "9", md: "11" },
              w: { base: "90px", md: "106px" },
              flex: "none",
              borderRadius: "md",
            })}
          />
        </div>
        <div
          className={css({
            display: { base: "flex", md: "none" },
            flexDirection: "column",
            gap: "2.5",
          })}
        >
          <Bone css={css.raw({ h: "11", w: "full", borderRadius: "md" })} />
          <Bone css={css.raw({ h: "11", w: "full", borderRadius: "md" })} />
        </div>
      </div>
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "2.5", md: "18px" },
          px: { base: "18px", md: "0" },
        })}
      >
        <div
          className={css({
            display: "grid",
            gap: { base: "2.5", md: "3" },
            gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" },
          })}
        >
          <div
            className={css(surfaceStyle, {
              display: "flex",
              flexDirection: "column",
              gap: "1",
              p: "4",
            })}
          >
            <TextBone text={eyebrowStyle} css={css.raw({ w: "16" })} />
            <TextBone
              text={css.raw({ fontSize: "26px", lineHeight: "1.25" })}
              css={css.raw({ w: "24" })}
            />
            <TextBone
              text={css.raw({ fontSize: "xs" })}
              css={css.raw({ w: "40" })}
            />
          </div>
          <div
            className={css(surfaceStyle, {
              display: "flex",
              flexDirection: "column",
              gap: "1.5",
              p: "4",
            })}
          >
            <TextBone text={eyebrowStyle} css={css.raw({ w: "14" })} />
            <TextBone
              text={css.raw({ fontSize: { base: "22px", md: "26px" } })}
              css={css.raw({ w: "28" })}
            />
            <Bone css={css.raw({ h: "2", w: "full" })} />
            <TextBone
              text={css.raw({ fontSize: "xs" })}
              css={css.raw({ w: "36" })}
            />
          </div>
          <div
            className={css(surfaceStyle, {
              display: "flex",
              flexDirection: "column",
              gap: "1",
              p: "4",
            })}
          >
            <TextBone text={eyebrowStyle} css={css.raw({ w: "16" })} />
            <TextBone
              text={css.raw({
                fontSize: { base: "lg", md: "26px" },
                lineHeight: { md: "1.25" },
              })}
              css={css.raw({ w: { base: "40", md: "16" } })}
            />
            <TextBone
              text={css.raw({
                display: { base: "none", md: "flex" },
                fontSize: "xs",
              })}
              css={css.raw({ w: "28" })}
            />
            <Bone css={css.raw({ h: "22px", w: "20", borderRadius: "full" })} />
          </div>
        </div>
        <div
          className={css({
            display: { base: "none", md: "flex" },
            flexDirection: "column",
            gap: "2",
          })}
        >
          <TextBone
            text={css.raw(eyebrowStyle, { fontSize: "lg" })}
            css={css.raw({ w: "36" })}
          />
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              fontSize: "13px",
            })}
          >
            {[
              { key: "a", w: css.raw({ w: "24" }) },
              { key: "b", w: css.raw({ w: "20" }) },
              { key: "c", w: css.raw({ w: "16" }) },
              { key: "d", w: css.raw({ w: "28" }) },
            ].map(({ key, w }, i) => (
              <div
                key={key}
                className={css({
                  display: "grid",
                  gridTemplateColumns: "32% 14% 17% minmax(0, 1fr) auto",
                  alignItems: "center",
                  borderColor: "rule",
                  borderBottomWidth: "1px",
                  px: "2",
                  py: "11px",
                })}
              >
                <TextBone css={w} />
                <Bone
                  css={css.raw({ h: "22px", w: "10", borderRadius: "full" })}
                />
                <TextBone
                  css={css.raw(i % 2 === 0 ? { w: "14" } : { w: "0" })}
                />
                <TextBone css={css.raw({ w: "28" })} />
                <TextBone css={css.raw({ w: "8" })} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
