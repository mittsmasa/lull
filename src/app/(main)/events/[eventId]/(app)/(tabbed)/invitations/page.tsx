import type { Metadata } from "next";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { InvitationsSkeleton } from "./_components/invitations-skeleton";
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
    <PageTransition>
      <PageReveal fallback={<InvitationsSkeleton />}>
        <InvitationsContent params={props.params} />
      </PageReveal>
    </PageTransition>
  );
}

async function InvitationsContent({
  params,
}: Pick<PageProps<"/events/[eventId]/invitations">, "params">) {
  const { eventId } = await params;
  const screen = await loadInvitationsScreen(eventId);
  return <InvitationsView screen={screen} selectedId={null} />;
}
