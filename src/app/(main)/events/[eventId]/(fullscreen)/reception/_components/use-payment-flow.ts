"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { calcDue } from "@/lib/payment";
import type { LookupPayment } from "../_actions";
import type { ReceptionActions } from "./reception-actions";
import { vibrate } from "./vibrate";

/** 決済 QR 提示中の入金確認。3 秒ごと最大 20 回（約 1 分）。招待状ページ側と同じ */
const PAYMENT_POLL_INTERVAL_MS = 3000;
const PAYMENT_POLL_MAX_COUNT = 20;

export type PayQrState =
  | { mode: "idle" }
  | { mode: "creating" }
  /** QR 提示中。exhausted は確認を打ち切ったあと（Checkout の URL 自体はまだ有効） */
  | { mode: "shown"; url: string; exhausted: boolean }
  | { mode: "error"; message: string };

/**
 * 1 つの招待の会費の受け取り（決済 QR の生成・入金確認・電子決済の記録）。
 * 招待を替えたら呼び出し側で key を替えて作り直す（前の招待の状態を残さない）。
 * 受け取った結果は onPaid で一覧へ返し、画面の正は一覧に置く。
 */
export function usePaymentFlow({
  invitationId,
  actions,
  onPaid,
  initial = { mode: "idle" },
}: {
  invitationId: string;
  actions: Pick<
    ReceptionActions,
    "createCheckout" | "paymentStatus" | "recordPayment"
  >;
  onPaid: (payment: LookupPayment) => void;
  initial?: PayQrState;
}) {
  const [qr, setQr] = useState<PayQrState>(initial);
  const [isPending, startTransition] = useTransition();

  const polling = qr.mode === "shown" && !qr.exhausted;
  useEffect(() => {
    if (!polling) return;
    let cancelled = false;
    let count = 0;

    const check = async () => {
      try {
        const result = await actions.paymentStatus(invitationId);
        if (cancelled || "error" in result) return;
        onPaid(result.payment);
        // 差額決済では受領記録がある状態で提示するため、未受領額が 0 になったかで見る
        if (calcDue(result.payment, result.payment.billing.total) === 0) {
          setQr({ mode: "idle" });
          vibrate(10);
          toast.success("お支払いを確認しました");
        }
      } catch (error) {
        // 一時的な通信断。次の確認で取り直すため画面は変えない
        console.error("Failed to check payment status:", error);
      }
    };

    const timer = setInterval(() => {
      count += 1;
      if (count > PAYMENT_POLL_MAX_COUNT) {
        clearInterval(timer);
        setQr((prev) =>
          prev.mode === "shown" ? { ...prev, exhausted: true } : prev,
        );
        return;
      }
      void check();
    }, PAYMENT_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [polling, invitationId, actions, onPaid]);

  const showQr = () => {
    setQr({ mode: "creating" });
    startTransition(async () => {
      try {
        const result = await actions.createCheckout(invitationId);
        if ("paid" in result) {
          // 生成の前に支払い済みだと分かった（webhook が先に届いていた等）
          onPaid(result.payment);
          setQr({ mode: "idle" });
          toast.success("お支払いはすでに受け取っています");
          return;
        }
        if ("error" in result) {
          setQr({ mode: "error", message: result.error });
          return;
        }
        setQr({ mode: "shown", url: result.url, exhausted: false });
      } catch (error) {
        console.error("Failed to create onsite checkout session:", error);
        setQr({
          mode: "error",
          message: "決済 QR を準備できませんでした",
        });
      }
    });
  };

  const recordElectronic = () => {
    startTransition(async () => {
      try {
        const result = await actions.recordPayment(invitationId);
        if ("error" in result) {
          toast.error(result.error);
          return;
        }
        onPaid(result.payment);
        setQr({ mode: "idle" });
        toast.success("電子決済での受領を記録しました");
      } catch (error) {
        console.error("Failed to record onsite payment:", error);
        toast.error("受領を記録できませんでした。もう一度試してください");
      }
    });
  };

  return {
    qr,
    isPending,
    showQr,
    recordElectronic,
    /** 打ち切った確認をもう一度始める（QR も出し直す） */
    recheck: () =>
      setQr((prev) =>
        prev.mode === "shown" ? { ...prev, exhausted: false } : prev,
      ),
    /** 決済 QR を閉じてグループ表示へ戻る（未払いのまま） */
    close: () => setQr({ mode: "idle" }),
  };
}
