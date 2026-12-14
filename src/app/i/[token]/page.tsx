import { SaveGuestToken } from "@/components/guest-token-store";
import { PageReveal } from "@/components/lull/transitions";
import { isInvalidated } from "@/lib/invitation-admin";
import {
  findReceivedAmount,
  selectInvitationView,
  summarizeGuestPayment,
} from "@/lib/invitation-view";
import { calcBilling, calcChangeFloor } from "@/lib/payment";
import {
  getInvitationByToken,
  getSeatSummary,
  type InvitationForResponse,
} from "@/lib/queries/invitations";
import { getProgramsByEventId } from "@/lib/queries/programs";
import { isStripeEnabled } from "@/lib/stripe";
import { AnswerSheet } from "./_components/answer-sheet";
import { InstallLink, InstallSheet } from "./_components/install-sheet";
import { InvitationSkeleton } from "./_components/invitation-skeleton";
import { InviteShell } from "./_components/invite-parts";
import { PaymentPanel } from "./_components/payment-panel";
import { AcceptedView } from "./_components/view-accepted";
import { BeforeView, FullView } from "./_components/view-before";
import { DayofView } from "./_components/view-dayof";
import { DeclinedView } from "./_components/view-declined";
import {
  ExpiredView,
  InvalidView,
  NotFoundView,
  PreparingView,
  RestrictedView,
} from "./_components/view-ends";
import { MemoryView } from "./_components/view-memory";

export default function InvitationResponsePage(props: PageProps<"/i/[token]">) {
  return (
    <InviteShell>
      <PageReveal fallback={<InvitationSkeleton />}>
        <InvitationResponseContent
          params={props.params}
          searchParams={props.searchParams}
        />
      </PageReveal>
    </InviteShell>
  );
}

function currentBillingTotal(invitation: InvitationForResponse): number {
  const { event } = invitation;
  return calcBilling(
    {
      attendanceFee: event.attendanceFee,
      afterPartyEnabled: event.afterPartyEnabled,
      afterPartyFee: event.afterPartyFee,
    },
    {
      status: invitation.status,
      companionCount: invitation.companions.length,
      afterPartyAttendance: invitation.afterPartyAttendance,
      afterPartyCompanionCount: invitation.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
    },
  ).total;
}

async function InvitationResponseContent({
  params,
  searchParams: searchParamsPromise,
}: Pick<PageProps<"/i/[token]">, "params" | "searchParams">) {
  const { token } = await params;
  const searchParams = await searchParamsPromise;
  // クエリは表示の出し分けにのみ使う。支払済み判定は常に DB の値
  const paymentQuery =
    searchParams.payment === "success"
      ? ("success" as const)
      : searchParams.payment === "cancelled"
        ? ("cancelled" as const)
        : null;
  // 決済完了時に success_url へ付与される Checkout セッション ID。
  // webhook が届かない場合のフォールバック確認に使う
  const sessionId =
    paymentQuery === "success" && typeof searchParams.session_id === "string"
      ? searchParams.session_id
      : null;
  // ?answer で回答シートを開く。値は開いたときの出欠（decline / accept）
  const answerParam =
    typeof searchParams.answer === "string" ? searchParams.answer : null;

  const invitation = await getInvitationByToken(token);
  if (!invitation) return <NotFoundView />;

  const { event } = invitation;
  const seats =
    event.totalSeats !== null &&
    (event.status === "published" || event.status === "ongoing")
      ? await getSeatSummary(event.id, event.totalSeats)
      : null;
  const remainingSeats = seats?.remaining ?? null;

  const view = selectInvitationView({
    eventStatus: event.status,
    invitationStatus: invitation.status,
    isInvalidated: isInvalidated(invitation),
    remainingSeats,
  });

  switch (view.kind) {
    case "invalid":
      return <InvalidView />;
    case "restricted":
      return <RestrictedView event={event} />;
    case "preparing":
      return <PreparingView event={event} />;
    case "expired":
      return <ExpiredView event={event} />;
  }

  const programs = event.showProgram
    ? await getProgramsByEventId(event.id)
    : [];
  const stripeEnabled = isStripeEnabled();
  const billingTotal = currentBillingTotal(invitation);
  const paymentState = summarizeGuestPayment({
    billingTotal,
    paidAmount: invitation.paidAmount,
    receipts: invitation.receipts,
    stripeEnabled,
  });
  const basePath = `/i/${token}`;
  const qrPath = basePath;

  if (view.kind === "memory") {
    return (
      <MemoryView
        invitation={invitation}
        programs={programs}
        qrPath={qrPath}
        paymentState={paymentState}
      />
    );
  }

  const answerSheet =
    view.canAnswer && answerParam !== null ? (
      <AnswerSheet
        token={token}
        invitation={invitation}
        event={event}
        inviterName={invitation.inviterDisplayName}
        stripeEnabled={stripeEnabled}
        initialAttendance={
          answerParam === "decline" ||
          (answerParam !== "accept" && invitation.status === "declined") ||
          view.kind === "full"
            ? "declined"
            : "accepted"
        }
        changeFloor={calcChangeFloor(invitation, billingTotal)}
        currentBillingTotal={billingTotal}
        paidAmount={invitation.paidAmount}
      />
    ) : null;

  const payment =
    invitation.status === "accepted" ? (
      <PaymentPanel
        token={token}
        state={paymentState}
        tone={view.kind === "dayof" ? "dayof" : "accepted"}
        paymentQuery={paymentQuery}
        sessionId={sessionId}
        receivedAmount={findReceivedAmount(invitation, sessionId)}
      />
    ) : null;

  let body: React.ReactNode;
  switch (view.kind) {
    case "before":
      body = (
        <BeforeView
          invitation={invitation}
          programs={programs}
          remainingSeats={remainingSeats}
          answerHref={`${basePath}?answer`}
          stripeEnabled={stripeEnabled}
        />
      );
      break;
    case "full":
      body = (
        <FullView
          invitation={invitation}
          programs={programs}
          declineHref={`${basePath}?answer=decline`}
        />
      );
      break;
    case "accepted":
      body = (
        <AcceptedView
          invitation={invitation}
          programs={programs}
          qrPath={qrPath}
          answerHref={view.canAnswer ? `${basePath}?answer` : null}
          payment={payment}
          paymentFirst={paymentQuery === "success"}
          installLink={<InstallLink />}
        />
      );
      break;
    case "declined":
      body = (
        <DeclinedView
          invitation={invitation}
          programs={programs}
          remainingSeats={remainingSeats}
          answerHref={view.canAnswer ? `${basePath}?answer=accept` : null}
          paymentState={paymentState}
        />
      );
      break;
    case "dayof":
      body = (
        <DayofView
          invitation={invitation}
          programs={programs}
          qrPath={qrPath}
          payment={payment}
          paymentState={paymentState}
        />
      );
      break;
    default: {
      // view の 3 つ目の形は kind が union なので、view ではなく kind で網羅を確かめる
      const unreachable: never = view.kind;
      throw new Error(`未知の招待状の表示: ${unreachable}`);
    }
  }

  return (
    <>
      <SaveGuestToken token={token} />
      {body}
      {answerSheet}
      {invitation.status === "accepted" && <InstallSheet token={token} />}
    </>
  );
}
