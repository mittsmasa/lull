"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  confirmCheckoutPayment,
  createCheckoutSession,
} from "@/app/i/[token]/_actions";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { PaymentPanelView } from "./payment-panel-view";
import { POLL_MAX_COUNT, selectPaymentPhase } from "./payment-phase";

const POLL_INTERVAL_MS = 3000;

/**
 * お支払い欄の操作（決済画面を開く・戻った直後の確認）を持つ。
 * 決済から戻った直後（?payment=success）は、セッション ID でサーバー側の入金確認を
 * 呼びつつ、DB の受領記録が反映されるまで再取得する。webhook が届かなくても反映される。
 * 支払済みかどうかは常に DB の値（state）で決め、URL のクエリは表示の出し分けにだけ使う
 */
export function PaymentPanel({
  token,
  state,
  tone,
  paymentQuery,
  sessionId,
  receivedAmount,
}: {
  token: string;
  state: GuestPaymentState;
  tone: "accepted" | "dayof";
  paymentQuery: "success" | "cancelled" | null;
  sessionId: string | null;
  /** session_id のセッションで受け取った額（findReceivedAmount） */
  receivedAmount?: number;
}) {
  const router = useRouter();
  const [starting, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pollCount, setPollCount] = useState(0);
  const pollCountRef = useRef(0);
  const settled = state.kind !== "due";
  const returned = paymentQuery === "success";

  useEffect(() => {
    if (!returned || settled) return;
    let cancelled = false;

    const sync = async () => {
      if (sessionId) {
        // 確認に失敗しても webhook 経由の反映があり得るので、結果は見ずに続ける
        await callAction(() => confirmCheckoutPayment(token, sessionId));
      }
      if (!cancelled) router.refresh();
    };

    void sync();
    const timer = setInterval(() => {
      pollCountRef.current += 1;
      setPollCount(pollCountRef.current);
      if (pollCountRef.current >= POLL_MAX_COUNT) {
        clearInterval(timer);
        return;
      }
      void sync();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [returned, settled, sessionId, token, router]);

  const phase = selectPaymentPhase({
    state,
    paymentQuery,
    pollCount,
    starting,
    error,
  });

  const handlePay = () => {
    setError(null);
    startTransition(async () => {
      const outcome = await callAction(() => createCheckoutSession(token));
      if (!outcome.sent) {
        setError(ACTION_UNSENT_MESSAGE);
        return;
      }
      const { result } = outcome;
      // 決済済みだった場合（webhook 未達）はこの場で記録が入っている
      if ("paid" in result) {
        toast.success("お支払いはすでに完了しています");
        router.refresh();
        return;
      }
      if ("error" in result) {
        setError(result.error);
        return;
      }
      window.location.assign(result.url);
    });
  };

  return (
    <PaymentPanelView
      state={state}
      phase={phase}
      tone={tone}
      receivedAmount={receivedAmount}
      onPay={handlePay}
      // 同じ URL（?payment=success&session_id=…）で開き直し、確認をやり直す
      onReload={() => window.location.reload()}
    />
  );
}
