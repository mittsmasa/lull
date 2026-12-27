import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { canCheckIn } from "@/lib/event-status";
import { getEventMembership } from "@/lib/queries/events";
import {
  getCheckInSummary,
  getEventForInvitationManagement,
  getReceptionRoster,
} from "@/lib/queries/invitations";
import { receptionRosterScope } from "@/lib/reception";
import { requireSessionForRender } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";
import { css } from "@/styled-system/css";
import { ReceptionClient } from "./_components/reception-client";
import { ReceptionClosed } from "./_components/reception-screen";

/**
 * 受付（M9）。タブとサイドバーを隠す全画面（(app) の layout の外）。
 * 「終える」でホームへ戻る。
 */
export default function ReceptionPage(
  props: PageProps<"/events/[eventId]/reception">,
) {
  return (
    <Suspense fallback={<ReceptionSkeleton />}>
      <ReceptionContent params={props.params} />
    </Suspense>
  );
}

async function ReceptionContent({
  params,
}: Pick<PageProps<"/events/[eventId]/reception">, "params">) {
  const { eventId } = await params;
  const session = await requireSessionForRender();

  const membership = await getEventMembership(eventId, session.user.id);
  if (!membership) notFound();

  const event = await getEventForInvitationManagement(eventId);
  if (!event) notFound();

  // 開催前は一覧を取らない（ゲストの名前や受領の状態を画面に送らない）
  if (!canCheckIn(event.status)) return <ReceptionClosed eventId={event.id} />;

  // 出席以外の招待をどこまで載せるかは役割と段階で決める（receptionRosterScope）
  const scope = receptionRosterScope(membership.role, event.status);
  const [summary, roster] = await Promise.all([
    getCheckInSummary(eventId),
    getReceptionRoster(
      eventId,
      scope === "all" ? { scope } : { scope, memberId: membership.id },
    ),
  ]);

  // 一覧を取った時刻は「18:51 時点」として出す。要求ごとの時刻なので prerender から外す
  await connection();
  const fetchedAt = Date.now();

  return (
    <ReceptionClient
      event={{
        id: event.id,
        name: event.name,
        status: event.status,
        attendanceFee: event.attendanceFee,
        afterPartyEnabled: event.afterPartyEnabled,
        afterPartyFee: event.afterPartyFee,
      }}
      summary={summary}
      roster={roster}
      stripeEnabled={isStripeEnabled()}
      fetchedAt={fetchedAt}
    />
  );
}

/**
 * 読み込み中。ReceptionScreen の読み取りの画面と同じく、上のバー（PC は見出しの行）、
 * カメラの面と照準の枠、PC は下の名前検索と右の「この端末の記録」、モバイルは下端の 2 つの操作
 */
function ReceptionSkeleton() {
  return (
    <LoadingRegion
      subject="受付"
      css={css.raw({
        display: "flex",
        minH: "100dvh",
        flexDirection: "column",
        bg: "paper",
      })}
    >
      <div
        className={css({
          display: { base: "none", md: "flex" },
          alignItems: "center",
          gap: "4",
          px: "6",
          py: "3.5",
        })}
      >
        <TextBone
          text={css.raw({ fontSize: "13px" })}
          css={css.raw({ w: "20" })}
        />
        <TextBone
          text={css.raw({ textStyle: "cond", fontSize: "20px" })}
          css={css.raw({ w: "24" })}
        />
        <TextBone css={css.raw({ w: "40" })} />
        <span className={css({ flex: "1" })} />
        <TextBone
          text={css.raw({ fontSize: "13px" })}
          css={css.raw({ w: "7" })}
        />
        <TextBone
          text={css.raw({ fontSize: "22px" })}
          css={css.raw({ w: "16" })}
        />
        <TextBone
          text={css.raw({ fontSize: "12px" })}
          css={css.raw({ w: "28" })}
        />
      </div>
      <div
        className={css({
          display: { base: "flex", md: "grid" },
          flex: "1",
          flexDirection: "column",
          minH: { md: "0" },
          gridTemplateColumns: { md: "minmax(0, 1fr) 440px" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flex: "1",
            flexDirection: "column",
            gap: { md: "3.5" },
            px: { md: "6" },
            pt: { md: "2" },
            pb: { md: "6" },
          })}
        >
          <div
            className={css({
              display: { base: "flex", md: "none" },
              minH: "14",
              alignItems: "center",
              gap: "2.5",
              px: "18px",
              py: "3.5",
            })}
          >
            <TextBone
              text={css.raw({ w: "72px", fontSize: "13px" })}
              css={css.raw({ w: "8" })}
            />
            <TextBone
              text={css.raw({
                flex: "1",
                justifyContent: "center",
                fontSize: "15px",
              })}
              css={css.raw({ w: "8" })}
            />
            <TextBone
              text={css.raw({
                w: "72px",
                justifyContent: "flex-end",
                fontSize: "15px",
              })}
              css={css.raw({ w: "10" })}
            />
          </div>
          <div
            className={css({
              display: "flex",
              minH: "320px",
              flex: { base: "1", md: "none" },
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "4",
              bg: "ink",
              h: { md: "440px" },
              borderRadius: { md: "xl" },
            })}
          >
            <span
              className={css({
                size: "220px",
                borderRadius: "20px",
                shadow: "inset 0 0 0 3px var(--l-card)",
              })}
            />
            <TextBone
              text={css.raw({ fontSize: "13px" })}
              css={css.raw({ w: "48", bg: "paper/25" })}
            />
          </div>
          <div
            className={css({
              display: { base: "none", md: "flex" },
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <Bone css={css.raw({ h: "11", flex: "1", borderRadius: "md" })} />
            <Bone css={css.raw({ h: "11", w: "16", borderRadius: "md" })} />
          </div>
          <div
            className={css({
              display: { base: "flex", md: "none" },
              gap: "2.5",
              px: "4",
              pt: "2.5",
              pb: "calc(16px + env(safe-area-inset-bottom))",
            })}
          >
            <Bone css={css.raw({ h: "14", flex: "1", borderRadius: "md" })} />
            <Bone css={css.raw({ h: "14", flex: "1.4", borderRadius: "md" })} />
          </div>
        </div>
        <div
          className={css({
            display: { base: "none", md: "flex" },
            flexDirection: "column",
            gap: "3",
            bg: "ticket",
            px: "8",
            py: "6",
            borderTopLeftRadius: { md: "xl" },
          })}
        >
          <TextBone
            text={css.raw({ textStyle: "cond", fontSize: "15px" })}
            css={css.raw({ w: "24" })}
          />
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              fontSize: "13px",
            })}
          >
            <TextBone css={css.raw({ w: "full" })} />
            <TextBone css={css.raw({ w: "33.3333%" })} />
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
