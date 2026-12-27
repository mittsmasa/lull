import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { PageReveal } from "@/components/lull/transitions";
import { canDeleteEvent, canEditEvent } from "@/lib/event-status";
import { getEventDetail, getEventMembership } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";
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
    <main className={css({ flex: "1" })}>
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
  css: cssProp,
}: {
  /** ラベルの棒の幅 */
  label: SystemStyleObject;
  /** 補足の棒の幅。無ければ補足を出さない */
  hint?: SystemStyleObject;
  css?: SystemStyleObject;
}) {
  return (
    <div
      className={css(
        { display: "flex", minW: "0", flexDirection: "column", gap: "1" },
        cssProp,
      )}
    >
      <TextBone
        text={css.raw({ fontSize: "13px", lineHeight: "1.5" })}
        css={label}
      />
      <Bone css={css.raw({ h: "11", w: "full", borderRadius: "md" })} />
      {hint && <TextBone text={css.raw({ fontSize: "xs" })} css={hint} />}
    </div>
  );
}

/** 欄の枠（SettingsForm の Section と同じ）。最初の欄だけ上の区切り線を持たない */
const sectionStyle = css.raw({
  display: "flex",
  flexDirection: "column",
  gap: { base: "2.5", md: "3" },
  borderColor: "rule",
  borderTopWidth: { base: "1px", md: "0" },
  px: "18px",
  pt: "3.5",
  _firstOfType: { borderTopWidth: "0" },
  borderRadius: { md: "10px" },
  bg: { md: "paper" },
  p: { md: "4" },
});

/**
 * 設定の骨格。モバイルの固定バー（56px）と、Basics / Fees / After party の欄を
 * SettingsForm と同じ並び（開催日・開演・開場の 3 列、座席数と参加費は PC で 320px）で出す。
 * バーを骨格でも確保しておき、読み込み後に上から割り込ませない
 */
function SettingsSkeleton() {
  return (
    <LoadingRegion subject="設定">
      <div
        className={css({
          position: "sticky",
          top: "0",
          zIndex: "30",
          display: { base: "grid", md: "none" },
          minH: "14",
          gridTemplateColumns: "72px 1fr 72px",
          alignItems: "center",
          gap: "2.5",
          bg: "paper",
          px: "18px",
          py: "2.5",
        })}
      >
        <TextBone
          text={css.raw({ fontSize: "13px" })}
          css={css.raw({ w: "7" })}
        />
        <TextBone
          text={css.raw({ justifyContent: "center", fontSize: "15px" })}
          css={css.raw({ w: "8" })}
        />
        <Bone
          css={css.raw({
            h: "9",
            w: "14",
            justifySelf: "flex-end",
            borderRadius: "md",
          })}
        />
      </div>
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "3", md: "18px" },
          pb: "10",
          maxW: { md: "860px" },
          px: { md: "8" },
          py: { md: "6" },
        })}
      >
        <div
          className={css({
            display: { base: "none", md: "flex" },
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: "4",
          })}
        >
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "1",
            })}
          >
            <TextBone text={settingsEyebrow} css={css.raw({ w: "16" })} />
            <TextBone
              text={css.raw({ fontSize: "22px", lineHeight: "1.375" })}
              css={css.raw({ w: "11" })}
            />
          </div>
          <Bone css={css.raw({ h: "11", w: "92px", borderRadius: "md" })} />
        </div>
        <div className={css({ display: { md: "none" } })} />
        <section className={css(sectionStyle)}>
          <TextBone text={settingsEyebrow} css={css.raw({ w: "14" })} />
          <FieldSkeleton label={css.raw({ w: "32" })} />
          <div
            className={css({
              display: "grid",
              gridTemplateColumns: {
                base: "repeat(2, minmax(0, 1fr))",
                md: "2fr 1fr 1fr",
              },
              alignItems: "flex-start",
              gap: { base: "3", md: "4" },
            })}
          >
            <FieldSkeleton
              label={css.raw({ w: "16" })}
              css={css.raw({
                gridColumn: { base: "span 2 / span 2", md: "span 1 / span 1" },
              })}
            />
            <FieldSkeleton label={css.raw({ w: "14" })} />
            <FieldSkeleton label={css.raw({ w: "8" })} />
          </div>
          <FieldSkeleton label={css.raw({ w: "14" })} />
          <FieldSkeleton
            label={css.raw({ w: "8" })}
            hint={css.raw({ w: "36" })}
          />
          <FieldSkeleton
            label={css.raw({ w: "12" })}
            hint={css.raw({ w: "72" })}
            css={css.raw({ w: { md: "80" } })}
          />
        </section>
        <section className={css(sectionStyle)}>
          <TextBone text={settingsEyebrow} css={css.raw({ w: "10" })} />
          <FieldSkeleton
            label={css.raw({ w: "36" })}
            hint={css.raw({ w: "40" })}
            css={css.raw({ w: { md: "80" } })}
          />
        </section>
        <section className={css(sectionStyle)}>
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "3",
            })}
          >
            <TextBone text={settingsEyebrow} css={css.raw({ w: "20" })} />
            <Bone css={css.raw({ h: "26px", w: "11", borderRadius: "full" })} />
          </div>
          <FieldSkeleton
            label={css.raw({ w: "36" })}
            css={css.raw({ w: { md: "80" } })}
          />
        </section>
      </div>
    </LoadingRegion>
  );
}
