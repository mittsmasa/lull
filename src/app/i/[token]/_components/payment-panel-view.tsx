import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { formatYenJa } from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { cn } from "@/lib/utils";
import { InviteTab } from "./invite-parts";

/**
 * 招待状の「お支払い」欄。
 * - idle: いまの支払い状態（未払い・支払い済み・返金待ち）
 * - confirming / unconfirmed / completed: 決済画面から戻った直後（G3）
 */
export type PaymentPhase = "idle" | "confirming" | "unconfirmed" | "completed";

export type PaymentPanelViewProps = {
  state: GuestPaymentState;
  phase: PaymentPhase;
  /** 出席（公開中）と当日でボタンの強さを変える。当日は QR が主役 */
  tone: "accepted" | "dayof";
  /** 決済画面で取り消して戻ってきた */
  cancelled?: boolean;
  /** 決済画面を開けなかった理由（前の手続きが残っている等） */
  error?: string | null;
  /** 決済画面を開いている途中 */
  starting?: boolean;
  onPay?: () => void;
  onReload?: () => void;
};

const panel = "flex flex-col gap-3 rounded-lg bg-ticket p-[18px]";

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-bold">お支払い</h2>
      {children}
    </div>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-[22px] flex-none animate-spin rounded-full border-2 border-rule border-t-wine motion-reduce:animate-none"
    />
  );
}

export function PaymentPanelView({
  state,
  phase,
  tone,
  cancelled = false,
  error,
  starting = false,
  onPay,
  onReload,
}: PaymentPanelViewProps) {
  if (phase === "confirming") {
    const amount = state.kind === "due" ? formatYenJa(state.due) : null;
    return (
      <div className="flex flex-col gap-2">
        <section aria-label="お支払い" className={panel} aria-busy="true">
          <Heading>
            <InviteTab tone="line">確認中</InviteTab>
          </Heading>
          <p
            role="status"
            className="flex items-center gap-3 text-[13px] text-ink2"
          >
            <Spinner />
            {amount ? `${amount}の支払い` : "お支払い"}
            を確認しています。このままお待ちください。
          </p>
        </section>
        <p className="text-ink2 text-xs">
          入場パスと回答は、この下にいつもどおり表示されます。
        </p>
      </div>
    );
  }

  if (phase === "unconfirmed") {
    return (
      <section aria-label="お支払い" className={panel}>
        <Heading>
          <InviteTab tone="line">未確認</InviteTab>
        </Heading>
        <Notice title="支払いをまだ確認できていません" live>
          決済の手続きが終わっていれば、数分で反映されます。もう一度支払わずに、少し待ってから再読み込みしてください。
        </Notice>
        <Button
          type="button"
          size="invite"
          variant="outline"
          className="w-full"
          onClick={onReload}
        >
          再読み込み
        </Button>
      </section>
    );
  }

  if (phase === "completed" && state.kind !== "none" && state.kind !== "due") {
    return (
      <section aria-label="お支払い" className={panel}>
        <Heading>
          <InviteTab>支払い済み</InviteTab>
        </Heading>
        <p role="status" className="text-[13px] text-ink2">
          お支払いを受け取りました。
        </p>
        <div className="flex justify-between gap-3 text-ink2 text-xs">
          <span>受領済み / ご請求</span>
          <span className="font-num">
            {formatYenJa(state.paidAmount)} / {formatYenJa(state.billingTotal)}
          </span>
        </div>
        <p className="text-ink2 text-xs">確認のメールを送りました。</p>
      </section>
    );
  }

  switch (state.kind) {
    case "none":
      return null;
    case "paid":
      return (
        <section
          aria-label="お支払い"
          className="flex items-center justify-between gap-3 lg:rounded-lg lg:bg-ticket lg:p-[18px]"
        >
          <span className="text-[13px]">
            <span className="hidden font-bold text-sm lg:inline">
              お支払い　
            </span>
            ご請求 <b className="font-num">{formatYenJa(state.billingTotal)}</b>
          </span>
          <InviteTab>支払い済み</InviteTab>
        </section>
      );
    case "refund":
      return (
        <section aria-label="お支払い" className={cn(panel, "gap-1.5")}>
          <Heading>
            <InviteTab tone="line">
              受領済み {formatYenJa(state.paidAmount)}
            </InviteTab>
          </Heading>
          <p className="text-ink2 text-xs">
            ご請求は {formatYenJa(state.billingTotal)}{" "}
            です。お返しについては、招待者・主催者にお問い合わせください。
          </p>
        </section>
      );
    case "due":
      return (
        <section
          aria-label="お支払い"
          className="flex flex-col gap-3 lg:rounded-lg lg:bg-ticket lg:p-[18px]"
        >
          <div className="hidden items-center justify-between gap-3 lg:flex">
            <h2 className="font-bold">お支払い</h2>
            <InviteTab>未払い {formatYenJa(state.due)}</InviteTab>
          </div>
          {state.paidAmount > 0 && (
            <div className="hidden justify-between gap-3 text-[13px] text-ink2 lg:flex">
              <span>
                ご請求{" "}
                <span className="font-num">
                  {formatYenJa(state.billingTotal)}
                </span>
              </span>
              <span>
                受領済み{" "}
                <span className="font-num">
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
          <div className="flex items-center justify-between gap-3 lg:block">
            <span className="text-[13px] lg:hidden">
              未払い{" "}
              <b className="font-num text-base">
                {state.due.toLocaleString("ja-JP")}
              </b>{" "}
              円
            </span>
            {state.online ? (
              <Button
                type="button"
                size="invite"
                variant={tone === "dayof" ? "outline" : "default"}
                className="lg:w-full"
                disabled={starting}
                onClick={onPay}
              >
                {starting ? (
                  "決済画面を開いています…"
                ) : (
                  // ボタンは flex で子の間に隙間が入るため、文言を 1 つの span にまとめる
                  <span>
                    <span className="hidden lg:inline">
                      {formatYenJa(state.due)}を
                    </span>
                    カードで支払う
                  </span>
                )}
              </Button>
            ) : (
              <span className="text-[13px] text-ink2 lg:block">
                当日、受付でお支払いください
              </span>
            )}
          </div>
          {tone === "accepted" && state.online && state.paidAmount > 0 && (
            <p className="text-ink2 text-xs">
              回答の変更でご請求が増えました。差額だけをお支払いください。
            </p>
          )}
          {error && (
            <Notice title="決済画面を開けませんでした" live>
              {error}
            </Notice>
          )}
        </section>
      );
  }
}
