import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { canCheckIn } from "@/lib/event-status";
import { getEventMembership } from "@/lib/queries/events";
import {
  getCheckInSummary,
  getEventForInvitationManagement,
  getReceptionRoster,
} from "@/lib/queries/invitations";
import { receptionRosterScope } from "@/lib/reception";
import { requireSessionForRender } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";
import { ReceptionClient } from "./_components/reception-client";
import { ReceptionClosed } from "./_components/reception-screen";

/**
 * 受付（M9）。タブとサイドバーを隠す全画面（(app) の layout の外）。
 * 「終える」でホームへ戻る。
 */
export default function ReceptionPage(
  props: PageProps<"/events/[eventId]/reception">,
) {
  return (
    <Suspense fallback={<ReceptionSkeleton />}>
      <ReceptionContent params={props.params} />
    </Suspense>
  );
}

async function ReceptionContent({
  params,
}: Pick<PageProps<"/events/[eventId]/reception">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();

  const membership = await getEventMembership(eventId, session.user.id);
  if (!membership) notFound();

  const event = await getEventForInvitationManagement(eventId);
  if (!event) notFound();

  // 開催前は一覧を取らない（ゲストの名前や受領の状態を画面に送らない）
  if (!canCheckIn(event.status)) return <ReceptionClosed eventId={event.id} />;

  // 出席以外の招待をどこまで載せるかは役割と段階で決める（receptionRosterScope）
  const scope = receptionRosterScope(membership.role, event.status);
  const [summary, roster] = await Promise.all([
    getCheckInSummary(eventId),
    getReceptionRoster(
      eventId,
      scope === "all" ? { scope } : { scope, memberId: membership.id },
    ),
  ]);

  // 一覧を取った時刻は「18:51 時点」として出す。要求ごとの時刻なので prerender から外す
  await connection();
  const fetchedAt = Date.now();

  return (
    <ReceptionClient
      event={{
        id: event.id,
        name: event.name,
        status: event.status,
        attendanceFee: event.attendanceFee,
        afterPartyEnabled: event.afterPartyEnabled,
        afterPartyFee: event.afterPartyFee,
      }}
      summary={summary}
      roster={roster}
      stripeEnabled={isStripeEnabled()}
      fetchedAt={fetchedAt}
    />
  );
}

/**
 * 読み込み中。ReceptionScreen の読み取りの画面と同じく、上のバー（PC は見出しの行）、
 * カメラの面と照準の枠、PC は下の名前検索と右の「この端末の記録」、モバイルは下端の 2 つの操作
 */
function ReceptionSkeleton() {
  return (
    <LoadingRegion subject="受付" className="flex min-h-dvh flex-col bg-paper">
      <div className="hidden items-center gap-4 px-6 py-3.5 md:flex">
        <TextBone text="text-[13px]" className="w-20" />
        <TextBone text="font-cond text-[20px]" className="w-24" />
        <TextBone className="w-40" />
        <span className="flex-1" />
        <TextBone text="text-[13px]" className="w-7" />
        <TextBone text="text-[22px]" className="w-16" />
        <TextBone text="text-[12px]" className="w-28" />
      </div>
      <div className="flex flex-1 flex-col md:grid md:min-h-0 md:grid-cols-[minmax(0,1fr)_440px]">
        <div className="flex flex-1 flex-col md:gap-3.5 md:px-6 md:pt-2 md:pb-6">
          <div className="flex min-h-14 items-center gap-2.5 px-[18px] py-3.5 md:hidden">
            <TextBone text="w-[72px] text-[13px]" className="w-8" />
            <TextBone
              text="flex-1 justify-center text-[15px]"
              className="w-8"
            />
            <TextBone
              text="w-[72px] justify-end text-[15px]"
              className="w-10"
            />
          </div>
          <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center gap-4 bg-ink md:h-[440px] md:flex-none md:rounded-xl">
            <span className="size-[220px] rounded-[20px] shadow-[inset_0_0_0_3px_var(--l-card)]" />
            <TextBone text="text-[13px]" className="w-48 bg-paper/25" />
          </div>
          <div className="hidden items-center gap-2.5 md:flex">
            <Bone className="h-11 flex-1 rounded-md" />
            <Bone className="h-11 w-16 rounded-md" />
          </div>
          <div className="flex gap-2.5 px-4 pt-2.5 pb-[calc(16px+env(safe-area-inset-bottom))] md:hidden">
            <Bone className="h-14 flex-1 rounded-md" />
            <Bone className="h-14 flex-[1.4] rounded-md" />
          </div>
        </div>
        <div className="hidden flex-col gap-3 bg-ticket px-8 py-6 md:flex md:rounded-tl-xl">
          <TextBone text="font-cond text-[15px]" className="w-24" />
          <div className="flex flex-col text-[13px]">
            <TextBone className="w-full" />
            <TextBone className="w-1/3" />
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
