"use client";

import { useEffect, useTransition } from "react";
import { toast } from "sonner";
import { calcDue } from "@/lib/payment";
import {
  networkErrorCopy,
  type PayEvent,
  type PayQrState,
  type ReceptionError,
  receptionErrorCopy,
} from "@/lib/reception";
import type { LookupPayment } from "../_actions";
import { pollUntilPaid } from "./poll-payment";
import type { ReceptionActions } from "./reception-actions";
import { vibrate } from "./vibrate";

/**
 * 1 つの招待の会費の受け取り（決済 QR の生成・入金確認・電子決済の受領）。
 * 決済 QR の状態（pay）の持ち主は受付の画面の状態（ReceptionUi.group.pay）で、
 * このフックは出来事（PayEvent）を返すだけ。招待を替えると画面の状態ごと捨てられる。
 * 受け取った結果は onPaid で一覧へ返し、画面の正は一覧に置く。
 */
export function usePaymentFlow({
  invitationId,
  pay,
  onPayEvent,
  actions,
  onPaid,
}: {
  invitationId: string;
  /** 今の決済 QR の状態 */
  pay: PayQrState;
  /** 状態を進める。招待を替えたあとに届いたものは画面側で捨てる */
  onPayEvent: (event: PayEvent) => void;
  actions: Pick<
    ReceptionActions,
    "createCheckout" | "checkPayment" | "receivePayment"
  >;
  /** 入金・受領の結果を一覧へ返す（effect が依存するので安定させる） */
  onPaid: (payment: LookupPayment) => void;
}) {
  const [isPending, startTransition] = useTransition();

  const polling = pay.mode === "shown" && !pay.exhausted;
  useEffect(() => {
    if (!polling) return;
    const controller = new AbortController();
    void pollUntilPaid({
      signal: controller.signal,
      check: async () => {
        const result = await actions.checkPayment(invitationId);
        if (!result.ok) return false;
        onPaid(result.payment);
        // 差額決済では受領記録がある状態で提示するため、未受領額が 0 になったかで見る
        return calcDue(result.payment, result.payment.billing.total) === 0;
      },
      // 一時的な通信断。次の確認で取り直すため画面は変えない
      onError: (error) =>
        console.error("Failed to check payment status:", error),
    }).then((outcome) => {
      if (outcome === "paid") {
        onPayEvent({ type: "close" });
        vibrate(10);
        toast.success("お支払いを確認しました");
      } else if (outcome === "gave_up") {
        onPayEvent({ type: "giveUp" });
      }
    });
    return () => controller.abort();
  }, [polling, invitationId, actions, onPaid, onPayEvent]);

  const showQr = () => {
    onPayEvent({ type: "create" });
    startTransition(async () => {
      try {
        const result = await actions.createCheckout(invitationId);
        if (!result.ok) {
          onPayEvent({
            type: "failed",
            message: result.error,
            code: result.code,
          });
          return;
        }
        if (result.status === "paid") {
          // 生成の前に支払い済みだと分かった（webhook が先に届いていた等）
          onPaid(result.payment);
          onPayEvent({ type: "close" });
          toast.success("お支払いはすでに受け取っています");
          return;
        }
        onPayEvent({ type: "created", url: result.url });
      } catch (error) {
        console.error("Failed to create onsite checkout session:", error);
        onPayEvent({
          type: "failed",
          message: networkErrorCopy.checkout.title,
          code: "network",
        });
      }
    });
  };

  const receiveElectronic = () => {
    startTransition(async () => {
      try {
        const result = await actions.receivePayment(invitationId);
        if (!result.ok) {
          showReceptionError(result);
          return;
        }
        onPaid(result.payment);
        onPayEvent({ type: "close" });
        toast.success("電子決済での受領を記録しました");
      } catch (error) {
        console.error("Failed to receive onsite payment:", error);
        const copy = networkErrorCopy.receive;
        toast.error(copy.title, { description: copy.hint });
      }
    });
  };

  return {
    isPending,
    showQr,
    receiveElectronic,
    /** 打ち切った確認をもう一度始める（QR も出し直す） */
    recheck: () => onPayEvent({ type: "recheck" }),
    /** 決済 QR を閉じてグループ表示へ戻る（未払いのまま） */
    close: () => onPayEvent({ type: "close" }),
  };
}

function showReceptionError(result: ReceptionError) {
  toast.error(result.error, {
    description: receptionErrorCopy[result.code].hint,
  });
}
