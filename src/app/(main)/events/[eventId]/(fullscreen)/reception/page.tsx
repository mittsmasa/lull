import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { LoadingRegion } from "@/components/lull/skeleton";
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

/** 読み込み中。カメラの面と下端の操作の形を先に出す */
function ReceptionSkeleton() {
  return (
    <LoadingRegion subject="受付" className="flex min-h-dvh flex-col bg-paper">
      <div className="min-h-14" />
      <div className="flex-1 bg-ink md:mx-6 md:mb-6 md:h-[440px] md:flex-none md:rounded-xl" />
      <div className="h-[88px] md:hidden" />
    </LoadingRegion>
  );
}
