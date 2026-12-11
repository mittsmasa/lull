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
import { cn } from "@/lib/utils";
import { EventHome } from "../../_components/event-home";
import { eyebrowClass, surfaceClass } from "../../_components/page-parts";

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

/**
 * ホームの骨格。いちばん多い「公開中・主催者」の EventHome と同じ並びにする:
 * 段階の帯（PC は右に段階のボタン 2 つ）、次にやること、モバイルの段階のボタン、
 * Guests / Seats / Money の 3 枚、PC の最近の回答
 */
/** 段階の帯の丸の幅（済みの段階は ✓ の分だけ広い） */
const STAGE_WIDTHS = [
  { stage: "draft", w: "w-[71px]" },
  { stage: "published", w: "w-14" },
  { stage: "ongoing", w: "w-14" },
  { stage: "finished", w: "w-11" },
];

function HomeSkeleton() {
  return (
    <LoadingRegion
      subject="ホーム"
      className="flex flex-col gap-3 pb-6 md:gap-[18px] md:px-8 md:py-6"
    >
      <div className="flex flex-col gap-3 px-[18px] md:px-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 text-xs md:text-[13px]">
            {STAGE_WIDTHS.map(({ stage, w }, i) => (
              <span key={stage} className="flex items-center gap-1">
                {i > 0 && (
                  <i aria-hidden className="block h-px w-2.5 bg-line" />
                )}
                <Bone className={`h-[calc(1lh+6px)] rounded-full ${w}`} />
              </span>
            ))}
          </div>
          <div className="hidden items-center gap-2.5 md:flex">
            <Bone className="h-11 w-[120px] rounded-md" />
            <Bone className="h-11 w-[120px] rounded-md" />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-[10px] bg-ticket px-3.5 py-3 md:bg-paper md:px-5 md:py-4">
          <div className="flex min-w-0 flex-1 flex-col">
            <TextBone text="text-[13px]" className="w-20" />
            <TextBone text="text-[15px] md:text-lg" className="w-40 md:w-48" />
            <TextBone text="hidden text-[13px] md:flex" className="w-80" />
          </div>
          <Bone className="h-9 w-[90px] flex-none rounded-md md:h-11 md:w-[106px]" />
        </div>
        <div className="flex flex-col gap-2.5 md:hidden">
          <Bone className="h-11 w-full rounded-md" />
          <Bone className="h-11 w-full rounded-md" />
        </div>
      </div>
      <div className="flex flex-col gap-2.5 px-[18px] md:gap-[18px] md:px-0">
        <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
          <div className={cn(surfaceClass, "flex flex-col gap-1 p-4")}>
            <TextBone text={eyebrowClass} className="w-16" />
            <TextBone text="text-[26px] leading-tight" className="w-24" />
            <TextBone text="text-xs" className="w-40" />
          </div>
          <div className={cn(surfaceClass, "flex flex-col gap-1.5 p-4")}>
            <TextBone text={eyebrowClass} className="w-14" />
            <TextBone text="text-[22px] md:text-[26px]" className="w-28" />
            <Bone className="h-2 w-full" />
            <TextBone text="text-xs" className="w-36" />
          </div>
          <div className={cn(surfaceClass, "flex flex-col gap-1 p-4")}>
            <TextBone text={eyebrowClass} className="w-16" />
            <TextBone
              text="text-lg md:text-[26px] md:leading-tight"
              className="w-40 md:w-16"
            />
            <TextBone text="hidden text-xs md:flex" className="w-28" />
            <Bone className="h-[22px] w-20 rounded-full" />
          </div>
        </div>
        <div className="hidden flex-col gap-2 md:flex">
          <TextBone text={cn(eyebrowClass, "text-lg")} className="w-36" />
          <div className="flex flex-col text-[13px]">
            {["w-24", "w-20", "w-16", "w-28"].map((w, i) => (
              <div
                key={w}
                className="grid grid-cols-[32%_14%_17%_minmax(0,1fr)_auto] items-center border-rule border-b px-2 py-[11px]"
              >
                <TextBone className={w} />
                <Bone className="h-[22px] w-10 rounded-full" />
                <TextBone className={i % 2 === 0 ? "w-14" : "w-0"} />
                <TextBone className="w-28" />
                <TextBone className="w-8" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
