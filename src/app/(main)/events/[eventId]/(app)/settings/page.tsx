import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { canDeleteEvent, canEditEvent } from "@/lib/event-status";
import { getEventDetail, getEventMembership } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";
import { DeleteEventSection } from "./_components/delete-event";
import { SettingsForm } from "./_components/settings-form";
import type { SettingsEvent } from "./_components/settings-parts";
import { SettingsView } from "./_components/settings-view";

export const metadata: Metadata = { title: "設定" };

/** M4 イベント設定。編集は主催者だけ、下書き・公開中だけ。削除は下書き・終了だけ */
export default function EventSettingsPage(
  props: PageProps<"/events/[eventId]/settings">,
) {
  return (
    <main className="flex-1">
      <Suspense fallback={<SettingsSkeleton />}>
        <SettingsContent params={props.params} />
      </Suspense>
    </main>
  );
}

async function SettingsContent({
  params,
}: Pick<PageProps<"/events/[eventId]/settings">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();
  const member = await getEventMembership(eventId, session.user.id);
  if (!member) notFound();
  const detail = await getEventDetail(eventId);
  if (!detail) notFound();

  const event: SettingsEvent = {
    id: detail.id,
    name: detail.name,
    status: detail.status,
    startDatetime: detail.startDatetime,
    openDatetime: detail.openDatetime,
    venue: detail.venue,
    address: detail.address,
    totalSeats: detail.totalSeats,
    attendanceFee: detail.attendanceFee,
    afterPartyEnabled: detail.afterPartyEnabled,
    afterPartyVenue: detail.afterPartyVenue,
    afterPartyStartTime: detail.afterPartyStartTime,
    afterPartyFee: detail.afterPartyFee,
    paymentNote: detail.paymentNote,
  };
  const isOrganizer = member.role === "organizer";
  const footer =
    isOrganizer && canDeleteEvent(event.status) ? (
      <DeleteEventSection eventId={event.id} eventName={event.name} />
    ) : undefined;

  if (isOrganizer && canEditEvent(event.status)) {
    return (
      <SettingsForm
        event={event}
        stripeEnabled={isStripeEnabled()}
        footer={footer}
      />
    );
  }

  const reason = !isOrganizer
    ? {
        title: "設定を変えられるのは主催者だけです",
        detail: "変えたいところがあれば、主催者に伝えてください。",
      }
    : event.status === "ongoing"
      ? {
          title: "開催中のため編集できません",
          detail: "設定を変えられるのは下書きと公開中のあいだです。",
        }
      : {
          title: "終了したため編集できません",
          detail: "設定を変えられるのは下書きと公開中のあいだです。",
        };
  return <SettingsView event={event} reason={reason} footer={footer} />;
}

function SettingsSkeleton() {
  const bar = "animate-pulse rounded bg-rule motion-reduce:animate-none";
  return (
    <div
      role="status"
      aria-label="読み込んでいます"
      className="flex flex-col gap-3 px-[18px] py-4 md:max-w-[860px] md:px-8 md:py-6"
    >
      <span className={`h-6 w-32 ${bar}`} />
      {["a", "b", "c"].map((key) => (
        <span key={key} className="h-28 rounded-[10px] bg-ticket md:bg-paper" />
      ))}
    </div>
  );
}
