import { useState } from "react";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatYenJa, formatYenNumber } from "@/lib/format";
import { PAID_METHOD_LABELS, STRIPE_MIN_AMOUNT_JPY } from "@/lib/payment";
import {
  type GroupPayment,
  type PayQrState,
  payErrorHint,
} from "@/lib/reception";
import { css } from "@/styled-system/css";
import { linkStyle } from "./reception-parts";

/**
 * グループ表示の「お支払い」（.la-surface.is-tight）。
 * 決済 QR と「電子決済で受領を記録」は常に並べる（決済 QR が使えない会でも受け取れるように）。
 * デザインに無い状態（受領済み・差額・内訳・QR の準備中と生成エラー・終了後）も同じ部品で出す。
 */
export function PaymentSection({
  payment,
  canReceive,
  stripeEnabled,
  qr,
  pending,
  onShowQr,
  onReceiveElectronic,
}: {
  payment: GroupPayment;
  /** 開催中だけ受け取れる（canReceivePayment） */
  canReceive: boolean;
  stripeEnabled: boolean;
  qr: PayQrState;
  pending: boolean;
  onShowQr: () => void;
  onReceiveElectronic: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { billing, received, paid, fullyPaid, due } = payment;

  // 請求も受領もなければ出さない（会費の無い会）
  if (billing.total <= 0 && !paid) return null;

  const canUseCheckout = stripeEnabled && due >= STRIPE_MIN_AMOUNT_JPY;
  const breakdown = [
    billing.attendanceSubtotal > 0 &&
      `参加費 ${formatYenJa(billing.attendanceFee)} × ${billing.attendeeCount} 名`,
    billing.afterPartySubtotal > 0 &&
      `懇親会 ${formatYenJa(billing.afterPartyFee)} × ${billing.afterPartyCount} 名`,
  ].filter(Boolean);

  const status = fullyPaid ? (
    <Badge variant="yes">受領済み</Badge>
  ) : paid ? (
    <Badge variant="alert">差額 {formatYenJa(due)}</Badge>
  ) : (
    <Badge variant="alert">未払い {formatYenJa(due)}</Badge>
  );

  return (
    <section
      aria-label="お支払い"
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "2.5",
        borderRadius: "10px",
        bg: "ticket",
        px: "3.5",
        py: "3",
        shadow: { md: "0 0 0 1px var(--l-rule)" },
      })}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2.5",
        })}
      >
        <h3 className={css({ fontWeight: "bold", fontSize: "14px" })}>
          お支払い
        </h3>
        {status}
      </div>
      <dl
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "0.5",
          fontSize: "12px",
          color: "ink2",
        })}
      >
        <div
          className={css({ display: "flex", flexWrap: "wrap", gapX: "1.5" })}
        >
          <dt>請求</dt>
          <dd>
            <span className={css({ color: "ink" })}>
              <span className={css({ textStyle: "num" })}>
                {formatYenNumber(billing.total)}
              </span>{" "}
              円
            </span>
            {breakdown.length > 0 && `（${breakdown.join(" + ")}）`}
          </dd>
        </div>
        {paid && (
          <div
            className={css({ display: "flex", flexWrap: "wrap", gapX: "1.5" })}
          >
            <dt>受領</dt>
            <dd>
              <span className={css({ color: "ink" })}>
                <span className={css({ textStyle: "num" })}>
                  {formatYenNumber(received.paidAmount)}
                </span>{" "}
                円
              </span>
              {`（${[...new Set(received.receipts.map((r) => PAID_METHOD_LABELS[r.method]))].join(" ・ ")}）`}
            </dd>
          </div>
        )}
      </dl>

      {fullyPaid ? (
        <p className={css({ fontSize: "12px", color: "ink2" })}>
          受領の取り消しは、招待の画面の「入金済みを解除」からできます。
        </p>
      ) : !canReceive ? (
        <p className={css({ fontSize: "12px", color: "ink2" })}>
          発表会は終了したため、会費は受け取れません。
        </p>
      ) : confirming ? (
        <ReceiveElectronicConfirm
          amount={due}
          pending={pending}
          onConfirm={() => {
            setConfirming(false);
            onReceiveElectronic();
          }}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <>
          {qr.mode === "error" && (
            <Notice title={qr.message} live>
              {payErrorHint(qr.code)}
            </Notice>
          )}
          {canUseCheckout ? (
            <div
              className={css({
                display: "flex",
                flexDirection: { base: "column", md: "row" },
                gap: { base: "2", md: "3" },
                alignItems: { md: "center" },
              })}
            >
              <div className={css({ display: "flex", flex: { md: "1" } })}>
                <Button
                  variant="outline"
                  width="full"
                  disabled={pending || qr.mode === "creating"}
                  aria-busy={qr.mode === "creating"}
                  onClick={onShowQr}
                >
                  {qr.mode === "creating"
                    ? "決済 QR を準備しています…"
                    : qr.mode === "error"
                      ? "もう一度 決済 QR を出す"
                      : paid
                        ? "差額の決済 QR を出す"
                        : "決済 QR を出す"}
                </Button>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setConfirming(true)}
                className={css(linkStyle, {
                  alignSelf: { base: "flex-start", md: "auto" },
                })}
              >
                <span className={css({ display: { md: "none" } })}>
                  決済 QR が使えないとき:{" "}
                </span>
                電子決済で受領を記録
              </button>
            </div>
          ) : (
            <>
              <p className={css({ fontSize: "12px", color: "ink2" })}>
                {stripeEnabled
                  ? `決済 QR は ${formatYenJa(STRIPE_MIN_AMOUNT_JPY)}以上のときに使えます。`
                  : "この会では決済 QR を使えません。"}
              </p>
              <Button
                variant="outline"
                width="full"
                disabled={pending}
                onClick={() => setConfirming(true)}
              >
                電子決済で受領を記録
              </Button>
            </>
          )}
        </>
      )}
    </section>
  );
}

/**
 * 「電子決済で受領を記録」の確認。受付では取り消せないため、押す前に額を見せて確かめる。
 * お支払い欄と、決済 QR で入金を確認できなかったときの両方で使う
 */
export function ReceiveElectronicConfirm({
  amount,
  pending,
  onConfirm,
  onCancel,
}: {
  /** 受け取った記録にする額（差額決済なら差額） */
  amount: number;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "2",
        borderRadius: "lg",
        bg: "paper",
        px: "3",
        py: "2.5",
      })}
    >
      <p className={css({ fontSize: "13px" })}>
        <span className={css({ textStyle: "num" })}>{formatYenJa(amount)}</span>
        を電子決済で受け取った記録にします。受付では取り消せません。
      </p>
      <div className={css({ display: "flex", gap: "2" })}>
        <Button size="sm" disabled={pending} onClick={onConfirm}>
          記録する
        </Button>
        <Button size="sm" variant="quiet" onClick={onCancel}>
          やめる
        </Button>
      </div>
    </div>
  );
}
