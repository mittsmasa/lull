import { redirect } from "next/navigation";
import { PageReveal } from "@/components/lull/transitions";
import {
  needsMembership,
  selectJoinBandEyebrow,
  selectJoinView,
} from "@/lib/join-view";
import { getEventMembership } from "@/lib/queries/events";
import { getPerformerInvitationByToken } from "@/lib/queries/members";
import { getSessionForRender } from "@/lib/session";
import { JoinForm } from "./_components/join-form";
import {
  JoinBand,
  JoinExpired,
  JoinInvalid,
  JoinShell,
  JoinSkeleton,
  JoinUsed,
} from "./_components/join-parts";

export default function JoinPage(props: PageProps<"/join/[token]">) {
  return (
    <JoinShell>
      <PageReveal fallback={<JoinSkeleton />}>
        <JoinContent params={props.params} />
      </PageReveal>
    </JoinShell>
  );
}

async function JoinContent({
  params,
}: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  const [invitation, session] = await Promise.all([
    getPerformerInvitationByToken(token),
    getSessionForRender(),
  ]);

  const input = invitation
    ? {
        status: invitation.status,
        acceptedByUserId: invitation.acceptedByUserId,
        eventStatus: invitation.event.status,
      }
    : null;
  const userId = session?.user.id ?? null;
  const isMember =
    invitation && userId && needsMembership(input, userId)
      ? !!(await getEventMembership(invitation.event.id, userId))
      : false;

  const view = selectJoinView({ invitation: input, userId, isMember });

  switch (view.kind) {
    case "home":
      // 参加した本人・すでにメンバー → イベントのホームへ
      redirect(`/events/${invitation?.event.id}`);
      break;
    case "invalid":
      return <JoinInvalid />;
    case "used":
      return <JoinUsed />;
    case "expired":
      // invitation は expired のとき必ずある（selectJoinView の判定順）
      if (!invitation) return null;
      return (
        <JoinExpired
          eventName={invitation.event.name}
          startDatetime={invitation.event.startDatetime}
        />
      );
    case "form":
      if (!invitation) return null;
      return (
        <>
          <JoinBand
            variant={view.signedIn ? "short" : "tall"}
            eyebrow={selectJoinBandEyebrow({
              signedIn: view.signedIn,
              inviterDisplayName: invitation.inviterDisplayName,
            })}
            eventName={invitation.event.name}
          />
          <JoinForm
            token={token}
            defaultDisplayName={invitation.displayName}
            signedIn={view.signedIn}
            email={session?.user.email}
            event={invitation.event}
          />
        </>
      );
    default: {
      const unreachable: never = view;
      throw new Error(`未知の参加ページの表示: ${JSON.stringify(unreachable)}`);
    }
  }
}
