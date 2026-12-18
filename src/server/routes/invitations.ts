import { Hono } from "hono";
import { isInvalidated } from "@/lib/invitation-admin";
import { selectInvitationView } from "@/lib/invitation-view";
import { getInvitationSummaryByToken } from "@/lib/queries/invitations";

/**
 * トップの「この端末で開いた招待状」カード（G5）に出す、イベント名と開演日時。
 *
 * 招待状ページと同じく token を知っていれば読める。返すのは、招待状ページが
 * 同じ token で見せている範囲と、会が終わったか（ended）に限る。ended はトップが
 * 終わった会の招待状を端末から忘れるために使う。ページが「無効」（イベント名を出さない）を
 * 出す招待は、存在しない token と区別せず 404 にする
 */
const app = new Hono().get("/:token/summary", async (c) => {
  // 名前・日時の変更や無効化をすぐ反映させる
  c.header("Cache-Control", "private, no-store");

  const invitation = await getInvitationSummaryByToken(c.req.param("token"));
  if (!invitation) return c.json({ error: "not_found" } as const, 404);

  const view = selectInvitationView({
    eventStatus: invitation.event.status,
    invitationStatus: invitation.status,
    isInvalidated: isInvalidated(invitation),
    // 残席は「無効」かどうかの判定に関係しない
    remainingSeats: null,
  });
  if (view.kind === "invalid") {
    return c.json({ error: "not_found" } as const, 404);
  }

  return c.json(
    {
      eventName: invitation.event.name,
      // 下書き（「準備中」）のページは名前だけを出し、日時は出さない
      startDatetime:
        view.kind === "preparing" ? null : invitation.event.startDatetime,
      // トップは終わった会の招待状を端末から忘れる。画面ではなく会の段階で決める
      ended: invitation.event.status === "finished",
    },
    200,
  );
});

export { app as invitationsRoute };
