import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { PageReveal } from "@/components/lull/transitions";
import { canDeleteEvent, canEditEvent } from "@/lib/event-status";
import { getEventDetail, getEventMembership } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";
import { cn } from "@/lib/utils";
import { DeleteEventSection } from "./_components/delete-event";
import { SettingsForm } from "./_components/settings-form";
import {
  type SettingsEvent,
  settingsEyebrow,
} from "./_components/settings-parts";
import { SettingsView } from "./_components/settings-view";

export const metadata: Metadata = { title: "設定" };

/** M4 イベント設定。編集は主催者だけ、下書き・公開中だけ。削除は下書き・終了だけ */
export default function EventSettingsPage(
  props: PageProps<"/events/[eventId]/settings">,
) {
  return (
    <main className="flex-1">
      <PageReveal fallback={<SettingsSkeleton />}>
        <SettingsContent params={props.params} />
      </PageReveal>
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

/** 入力欄 1 つの骨格（FormField と同じくラベル・入力・補足） */
function FieldSkeleton({
  label,
  hint,
  className,
}: {
  /** ラベルの棒の幅 */
  label: string;
  /** 補足の棒の幅。無ければ補足を出さない */
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <TextBone text="text-[13px] leading-normal" className={label} />
      <Bone className="h-11 w-full rounded-md" />
      {hint && <TextBone text="text-xs" className={hint} />}
    </div>
  );
}

/** 欄の枠（SettingsForm の Section と同じ）。最初の欄だけ上の区切り線を持たない */
const sectionClass =
  "flex flex-col gap-2.5 border-rule border-t px-[18px] pt-3.5 first-of-type:border-t-0 md:gap-3 md:rounded-[10px] md:border-t-0 md:bg-paper md:p-4";

/**
 * 設定の骨格。モバイルの固定バー（56px）と、Basics / Fees / After party の欄を
 * SettingsForm と同じ並び（開催日・開演・開場の 3 列、座席数と参加費は PC で 320px）で出す。
 * バーを骨格でも確保しておき、読み込み後に上から割り込ませない
 */
function SettingsSkeleton() {
  return (
    <LoadingRegion subject="設定">
      <div className="sticky top-0 z-30 grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 bg-paper px-[18px] py-2.5 md:hidden">
        <TextBone text="text-[13px]" className="w-7" />
        <TextBone text="justify-center text-[15px]" className="w-8" />
        <Bone className="h-9 w-14 justify-self-end rounded-md" />
      </div>
      <div className="flex flex-col gap-3 pb-10 md:max-w-[860px] md:gap-[18px] md:px-8 md:py-6">
        <div className="hidden items-end justify-between gap-4 md:flex">
          <div className="flex flex-col gap-1">
            <TextBone text={settingsEyebrow} className="w-16" />
            <TextBone text="text-[22px] leading-snug" className="w-11" />
          </div>
          <Bone className="h-11 w-[92px] rounded-md" />
        </div>
        <div className="md:hidden" />
        <section className={sectionClass}>
          <TextBone text={settingsEyebrow} className="w-14" />
          <FieldSkeleton label="w-32" />
          <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-[2fr_1fr_1fr] md:gap-4">
            <FieldSkeleton label="w-16" className="col-span-2 md:col-span-1" />
            <FieldSkeleton label="w-14" />
            <FieldSkeleton label="w-8" />
          </div>
          <FieldSkeleton label="w-14" />
          <FieldSkeleton label="w-8" hint="w-36" />
          <FieldSkeleton label="w-12" hint="w-72" className="md:w-80" />
        </section>
        <section className={sectionClass}>
          <TextBone text={settingsEyebrow} className="w-10" />
          <FieldSkeleton label="w-36" hint="w-40" className="md:w-80" />
        </section>
        <section className={sectionClass}>
          <div className="flex items-center justify-between gap-3">
            <TextBone text={settingsEyebrow} className="w-20" />
            <Bone className="h-[26px] w-11 rounded-full" />
          </div>
          <FieldSkeleton label="w-36" className="md:w-80" />
        </section>
      </div>
    </LoadingRegion>
  );
}
