import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Bone, LoadingRegion } from "@/components/lull/skeleton";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { type RecentReply, selectRecentReplies } from "@/lib/event-home";
import {
  getEventDetail,
  getEventMembership,
  getEventStats,
} from "@/lib/queries/events";
import { getInvitationsByEventId } from "@/lib/queries/invitations";
import { requireSessionForRender } from "@/lib/session";
import { EventHome } from "../../_components/event-home";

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

function HomeSkeleton() {
  return (
    <LoadingRegion
      subject="ホーム"
      className="flex flex-col gap-3 px-[18px] pb-6 md:gap-[18px] md:px-8 md:py-6"
    >
      <Bone className="h-6 w-64" />
      <span className="h-[68px] rounded-[10px] bg-ticket md:h-[86px] md:bg-paper" />
      <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
        {["a", "b", "c"].map((key) => (
          <span
            key={key}
            className="h-[104px] rounded-[10px] bg-ticket md:bg-paper"
          />
        ))}
      </div>
    </LoadingRegion>
  );
}
