import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageSkeletonBody } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { getEventMembership } from "@/lib/queries/events";
import {
  getEventForProgramManagement,
  getEventMembersForSelect,
  getProgramsByEventId,
} from "@/lib/queries/programs";
import { requireSessionForRender } from "@/lib/session";
import { ProgramView } from "./_components/program-view";

export const metadata: Metadata = { title: "プログラム" };

/**
 * M6 プログラム。全メンバーが編集できる。編集は ?edit=:programId（追加は ?edit=new）で開く。
 * ?edit と ?performer（出演者で絞り込み）はクライアントで読み、サーバーは読まない
 */
export default function ProgramPage(
  props: PageProps<"/events/[eventId]/program">,
) {
  return (
    <PageTransition>
      <PageReveal fallback={<PageSkeletonBody subject="演目" rows={6} />}>
        <ProgramContent params={props.params} />
      </PageReveal>
    </PageTransition>
  );
}

async function ProgramContent({
  params,
}: Pick<PageProps<"/events/[eventId]/program">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();

  const membership = await getEventMembership(eventId, session.user.id);
  if (!membership) notFound();

  const event = await getEventForProgramManagement(eventId);
  if (!event) notFound();

  const [programs, members] = await Promise.all([
    getProgramsByEventId(eventId),
    getEventMembersForSelect(eventId),
  ]);

  return (
    <ProgramView
      event={event}
      programs={programs}
      members={members}
      role={membership.role}
    />
  );
}
