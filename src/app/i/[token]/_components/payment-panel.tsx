"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  confirmCheckoutPayment,
  createCheckoutSession,
} from "@/app/i/[token]/_actions";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { PaymentPanelView, type PaymentPhase } from "./payment-panel-view";

const POLL_INTERVAL_MS = 3000;
const POLL_MAX_COUNT = 20; // 約 1 分で打ち切り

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
}: {
  token: string;
  state: GuestPaymentState;
  tone: "accepted" | "dayof";
  paymentQuery: "success" | "cancelled" | null;
  sessionId: string | null;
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
        try {
          await confirmCheckoutPayment(token, sessionId);
        } catch {
          // 確認に失敗しても webhook 経由の反映があり得るので続ける
        }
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

  let phase: PaymentPhase = "idle";
  if (returned) {
    if (settled) phase = "completed";
    else phase = pollCount < POLL_MAX_COUNT ? "confirming" : "unconfirmed";
  }

  const handlePay = () => {
    setError(null);
    startTransition(async () => {
      const result = await createCheckoutSession(token);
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
      cancelled={paymentQuery === "cancelled"}
      error={error}
      starting={starting}
      onPay={handlePay}
      // 同じ URL（?payment=success&session_id=…）で開き直し、確認をやり直す
      onReload={() => window.location.reload()}
    />
  );
}
