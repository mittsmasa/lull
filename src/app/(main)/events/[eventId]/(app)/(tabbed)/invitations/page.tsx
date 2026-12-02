import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeletonBody } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { InvitationsView } from "./_components/invitations-view";
import { loadInvitationsScreen } from "./_data";

export const metadata: Metadata = { title: "招待" };

/**
 * M7 招待。主催者は全員の招待（発行者の列と絞り込みつき）、出演者は自分の発行分。
 * 絞り込み（?filter・?issuer・?q）と発行シート（?new）はクライアントで読む
 */
export default function InvitationsPage(
  props: PageProps<"/events/[eventId]/invitations">,
) {
  return (
    <Suspense fallback={<PageSkeletonBody subject="招待" rows={6} />}>
      <InvitationsContent params={props.params} />
    </Suspense>
  );
}

async function InvitationsContent({
  params,
}: Pick<PageProps<"/events/[eventId]/invitations">, "params">) {
  const { eventId } = await params;
  const screen = await loadInvitationsScreen(eventId);
  return <InvitationsView screen={screen} selectedId={null} />;
}
