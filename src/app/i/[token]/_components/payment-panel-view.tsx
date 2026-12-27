import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { formatYenJa, formatYenNumber } from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { css } from "@/styled-system/css";
import { InviteTab } from "./invite-parts";
import type { PaymentPhase } from "./payment-phase";

/** 招待状の「お支払い」欄。段階（phase）は selectPaymentPhase で決める */

export type PaymentPanelViewProps = {
  state: GuestPaymentState;
  phase: PaymentPhase;
  /** 出席（公開中）と当日でボタンの強さを変える。当日は QR が主役 */
  tone: "accepted" | "dayof";
  /** 決済から戻った直後に、今回受け取った額。分からなければ額を出さない */
  receivedAmount?: number;
  onPay?: () => void;
  onReload?: () => void;
};

const panel = css.raw({
  display: "flex",
  flexDirection: "column",
  gap: "3",
  borderRadius: "lg",
  bg: "ticket",
  p: "18px",
});

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={css({
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
      })}
    >
      <h2 className={css({ fontWeight: "bold" })}>お支払い</h2>
      {children}
    </div>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className={css({
        size: "22px",
        flex: "none",
        animation: "spin 1s linear infinite",
        borderRadius: "full",
        borderWidth: "2px",
        borderColor: "rule",
        borderTopColor: "wine",
        _motionReduce: { animation: "none" },
      })}
    />
  );
}

export function PaymentPanelView({
  state,
  phase,
  tone,
  receivedAmount,
  onPay,
  onReload,
}: PaymentPanelViewProps) {
  if (phase.kind === "confirming") {
    const amount = state.kind === "due" ? formatYenJa(state.due) : null;
    return (
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "2" })}
      >
        <section aria-label="お支払い" className={css(panel)} aria-busy="true">
          <Heading>
            <InviteTab tone="line">確認中</InviteTab>
          </Heading>
          <p
            role="status"
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "3",
              fontSize: "13px",
              color: "ink2",
            })}
          >
            <Spinner />
            {amount ? `${amount}の支払い` : "お支払い"}
            を確認しています。このままお待ちください。
          </p>
        </section>
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          入場パスと回答は、この下にいつもどおり表示されます。
        </p>
      </div>
    );
  }

  if (phase.kind === "unconfirmed") {
    return (
      <section aria-label="お支払い" className={css(panel)}>
        <Heading>
          <InviteTab tone="line">未確認</InviteTab>
        </Heading>
        <Notice title="支払いをまだ確認できていません" live>
          決済の手続きが終わっていれば、数分で反映されます。もう一度支払わずに、少し待ってから再読み込みしてください。
        </Notice>
        <Button
          type="button"
          size="tall"
          variant="outline"
          width="full"
          onClick={onReload}
        >
          再読み込み
        </Button>
      </section>
    );
  }

  if (
    phase.kind === "completed" &&
    state.kind !== "none" &&
    state.kind !== "due"
  ) {
    return (
      <section aria-label="お支払い" className={css(panel)}>
        <Heading>
          <InviteTab>支払い済み</InviteTab>
        </Heading>
        <p role="status" className={css({ fontSize: "13px", color: "ink2" })}>
          {receivedAmount !== undefined
            ? `${formatYenJa(receivedAmount)}を受け取りました。`
            : "お支払いを受け取りました。"}
        </p>
        <div
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
            color: "ink2",
            fontSize: "xs",
          })}
        >
          <span>受領済み / ご請求</span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(state.paidAmount)} / {formatYenJa(state.billingTotal)}
          </span>
        </div>
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          確認のメールを送りました。
        </p>
      </section>
    );
  }

  // ここに来るのは idle。戻った直後の段階は上で返している
  const cancelled = phase.kind === "idle" && phase.cancelled;
  const checkout =
    phase.kind === "idle" ? phase.checkout : ({ status: "ready" } as const);
  const starting = checkout.status === "starting";

  switch (state.kind) {
    case "none":
      return null;
    case "paid":
      return (
        <section
          aria-label="お支払い"
          className={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
            borderRadius: { lg: "lg" },
            bg: { lg: "ticket" },
            p: { lg: "18px" },
          })}
        >
          <span className={css({ fontSize: "13px" })}>
            <span
              className={css({
                display: { base: "none", lg: "inline" },
                fontWeight: "bold",
                fontSize: "sm",
              })}
            >
              お支払い　
            </span>
            ご請求{" "}
            <b className={css({ textStyle: "num" })}>
              {formatYenJa(state.billingTotal)}
            </b>
          </span>
          <InviteTab>支払い済み</InviteTab>
        </section>
      );
    case "refund":
      return (
        <section aria-label="お支払い" className={css(panel, { gap: "1.5" })}>
          <Heading>
            <InviteTab tone="line">
              受領済み {formatYenJa(state.paidAmount)}
            </InviteTab>
          </Heading>
          <p className={css({ color: "ink2", fontSize: "xs" })}>
            ご請求は {formatYenJa(state.billingTotal)}{" "}
            です。お返しについては、招待者・主催者にお問い合わせください。
          </p>
        </section>
      );
    case "due":
      return (
        <section
          aria-label="お支払い"
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "3",
            borderRadius: { lg: "lg" },
            bg: { lg: "ticket" },
            p: { lg: "18px" },
          })}
        >
          <div
            className={css({
              display: { base: "none", lg: "flex" },
              alignItems: "center",
              justifyContent: "space-between",
              gap: "3",
            })}
          >
            <h2 className={css({ fontWeight: "bold" })}>お支払い</h2>
            <InviteTab>未払い {formatYenJa(state.due)}</InviteTab>
          </div>
          {state.paidAmount > 0 && (
            <div
              className={css({
                display: { base: "none", lg: "flex" },
                justifyContent: "space-between",
                gap: "3",
                fontSize: "13px",
                color: "ink2",
              })}
            >
              <span>
                ご請求{" "}
                <span className={css({ textStyle: "num" })}>
                  {formatYenJa(state.billingTotal)}
                </span>
              </span>
              <span>
                受領済み{" "}
                <span className={css({ textStyle: "num" })}>
                  {formatYenJa(state.paidAmount)}
                </span>
              </span>
            </div>
          )}
          {cancelled && (
            <Notice tone="info" live>
              お支払いは取り消されました。あらためて手続きできます。
            </Notice>
          )}
          <div
            className={css({
              display: { base: "flex", lg: "block" },
              alignItems: "center",
              justifyContent: "space-between",
              gap: "3",
            })}
          >
            <span
              className={css({ fontSize: "13px", display: { lg: "none" } })}
            >
              未払い{" "}
              <b className={css({ textStyle: "num", fontSize: "base" })}>
                {formatYenNumber(state.due)}
              </b>{" "}
              円
            </span>
            {state.online ? (
              <div className={css({ display: "flex" })}>
                <Button
                  type="button"
                  size="tall"
                  variant={tone === "dayof" ? "outline" : "default"}
                  width="full"
                  disabled={starting}
                  onClick={onPay}
                >
                  {starting ? (
                    "決済画面を開いています…"
                  ) : (
                    // ボタンは flex で子の間に隙間が入るため、文言を 1 つの span にまとめる
                    <span>
                      <span
                        className={css({
                          display: { base: "none", lg: "inline" },
                        })}
                      >
                        {formatYenJa(state.due)}を
                      </span>
                      カードで支払う
                    </span>
                  )}
                </Button>
              </div>
            ) : (
              <span
                className={css({
                  fontSize: "13px",
                  color: "ink2",
                  display: { lg: "block" },
                })}
              >
                当日、受付でお支払いください
              </span>
            )}
          </div>
          {tone === "accepted" && state.online && state.paidAmount > 0 && (
            <p className={css({ color: "ink2", fontSize: "xs" })}>
              回答の変更でご請求が増えました。差額だけをお支払いください。
            </p>
          )}
          {checkout.status === "failed" && (
            <Notice title="決済画面を開けませんでした" live>
              {checkout.message}
            </Notice>
          )}
        </section>
      );
    default: {
      const unreachable: never = state;
      throw new Error(`未知のお支払いの段階: ${JSON.stringify(unreachable)}`);
    }
  }
}
