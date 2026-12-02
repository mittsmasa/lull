import { redirect } from "next/navigation";
import { Suspense } from "react";
import { needsMembership, resolveJoinView } from "@/lib/join-view";
import { getEventMembership } from "@/lib/queries/events";
import { getPerformerInvitationByToken } from "@/lib/queries/members";
import { getSessionForRender } from "@/lib/session";
import { formatJoinDate } from "./_components/join-date";
import { JoinForm } from "./_components/join-form";
import {
  JoinBand,
  JoinShell,
  JoinSkeleton,
  JoinUnavailable,
} from "./_components/join-parts";

export default function JoinPage(props: PageProps<"/join/[token]">) {
  return (
    <JoinShell>
      <Suspense fallback={<JoinSkeleton />}>
        <JoinContent params={props.params} />
      </Suspense>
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

  const view = resolveJoinView({ invitation: input, userId, isMember });

  switch (view.kind) {
    case "home":
      // 参加した本人・すでにメンバー → イベントのホームへ
      redirect(`/events/${invitation?.event.id}`);
      break;
    case "invalid":
      return (
        <JoinUnavailable tab="Invalid link" title="この招待リンクは無効です">
          リンクが取り消されたか、URL
          が途中で切れています。主催者に確認してください。
        </JoinUnavailable>
      );
    case "used":
      return (
        <JoinUnavailable
          tab="Already used"
          title="この招待リンクはすでに使われています"
        >
          招待リンクは 1 人につき 1
          本です。参加したい場合は、主催者に新しいリンクを頼んでください。
        </JoinUnavailable>
      );
    case "expired":
      // invitation は expired のとき必ずある（resolveJoinView の判定順）
      if (!invitation) return null;
      return (
        <>
          <JoinBand
            variant="closed"
            eyebrow="CLOSED"
            eventName={invitation.event.name}
          />
          <JoinUnavailable title="この招待リンクは期限切れです" afterBand>
            発表会は {formatJoinDate(invitation.event.startDatetime, "ja")}{" "}
            に終わりました。
          </JoinUnavailable>
        </>
      );
    case "form":
      if (!invitation) return null;
      return (
        <>
          <JoinBand
            variant={view.signedIn ? "short" : "tall"}
            eyebrow="出演者としての招待"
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
  }
}
