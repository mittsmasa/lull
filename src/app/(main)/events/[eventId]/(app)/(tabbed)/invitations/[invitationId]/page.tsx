import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageSkeletonBody } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { getInvitationForAdmin } from "@/lib/queries/invitations";
import { InvitationDetailSheet } from "../_components/invitation-detail";
import { InvitationsView } from "../_components/invitations-view";
import { loadInvitationsScreen } from "../_data";

export const metadata: Metadata = { title: "招待の詳細" };

/**
 * M8 招待の詳細。M7 の一覧の上にパネル（モバイルは全画面、PC は右）で開く。
 * 見られるのは主催者と、その招待を発行した出演者だけ。それ以外は 404
 */
export default function InvitationDetailPage(
  props: PageProps<"/events/[eventId]/invitations/[invitationId]">,
) {
  return (
    <PageTransition>
      <PageReveal fallback={<PageSkeletonBody subject="招待" rows={6} />}>
        <DetailContent params={props.params} />
      </PageReveal>
    </PageTransition>
  );
}

async function DetailContent({
  params,
}: Pick<PageProps<"/events/[eventId]/invitations/[invitationId]">, "params">) {
  const { eventId, invitationId } = await params;
  const screen = await loadInvitationsScreen(eventId);
  const detail = await getInvitationForAdmin({
    eventId,
    invitationId,
    userId: screen.userId,
  });
  if (!detail) notFound();

  return (
    <>
      <InvitationsView screen={screen} selectedId={detail.id} />
      <InvitationDetailSheet
        eventId={eventId}
        status={screen.status}
        role={screen.role}
        fees={screen.fees}
        invitation={detail}
      />
    </>
  );
}
