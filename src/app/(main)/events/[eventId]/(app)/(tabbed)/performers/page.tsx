import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageSkeletonBody } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { getEventMembership } from "@/lib/queries/events";
import {
  getEventForMemberManagement,
  getEventMembers,
  getPerformerInvitations,
} from "@/lib/queries/members";
import { requireSessionForRender } from "@/lib/session";
import { PerformersView } from "./_components/performers-view";

export const metadata: Metadata = { title: "出演者" };

/** M5 出演者。参加済みのメンバーと、まだ参加していない招待（主催者だけ）を並べる */
export default function PerformersPage(
  props: PageProps<"/events/[eventId]/performers">,
) {
  return (
    <PageTransition>
      <PageReveal fallback={<PageSkeletonBody subject="出演者" rows={5} />}>
        <PerformersContent params={props.params} />
      </PageReveal>
    </PageTransition>
  );
}

async function PerformersContent({
  params,
}: Pick<PageProps<"/events/[eventId]/performers">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();

  const membership = await getEventMembership(eventId, session.user.id);
  if (!membership) notFound();

  const event = await getEventForMemberManagement(eventId);
  if (!event) notFound();

  const isOrganizer = membership.role === "organizer";
  const [members, invitations] = await Promise.all([
    getEventMembers(eventId),
    // 出演者の招待（リンク）は主催者だけが扱う。出演者には渡さない
    isOrganizer ? getPerformerInvitations(eventId) : Promise.resolve([]),
  ]);

  return (
    <PerformersView
      eventId={event.id}
      status={event.status}
      members={members}
      invitations={invitations}
      currentUserId={session.user.id}
      role={membership.role}
    />
  );
}
