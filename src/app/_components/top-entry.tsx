"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type GuestInvitationSummary,
  GuestInvitationTicket,
} from "@/app/_components/guest-invitation-ticket";
import { SignInButton } from "@/app/_components/sign-in-button";
import {
  forgetGuestToken,
  getGuestToken,
  subscribeGuestToken,
} from "@/components/guest-token-store";
import { client } from "@/lib/rpc";

const FEATURES = [
  { label: "招待", text: "ゲストにリンクを送り、出欠と人数を集める" },
  { label: "座席", text: "残席と入金を、出演者と一緒に見守る" },
  { label: "受付", text: "当日は QR を読んで、来場を記録する" },
] as const;

// この端末で開いた招待状の token（localStorage）。サーバーでは読めないので null
const useGuestToken = () =>
  useSyncExternalStore(subscribeGuestToken, getGuestToken, () => null);

/**
 * 券に出すイベント名と開演日時を token から取る。
 * 招待が無い・無効（404）か、会が終わっていれば、token を端末から忘れる。
 * 通信エラー・5xx では忘れない（一時的な失敗で戻れなくなるため）
 */
function useGuestInvitationSummary(token: string | null) {
  // どの token の結果かを一緒に持ち、token が変わったら読み込み中に戻す
  const [result, setResult] = useState<{
    token: string;
    summary: GuestInvitationSummary;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    client.api.invitations[":token"].summary
      .$get({ param: { token } }, { init: { signal: controller.signal } })
      .then(async (res) => {
        if (res.status === 404) {
          forgetGuestToken(token);
          return;
        }
        if (res.status !== 200) {
          setResult({ token, summary: { state: "failed" } });
          return;
        }
        const { ended, ...body } = await res.json();
        if (ended) {
          forgetGuestToken(token);
          return;
        }
        setResult({ token, summary: { state: "loaded", ...body } });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setResult({ token, summary: { state: "failed" } });
      });
    return () => controller.abort();
  }, [token]);

  if (!token) return null;
  if (result?.token !== token) return { state: "loading" } as const;
  return result.summary;
}

/**
 * トップの入口。主催者・出演者は Google でログイン。
 * この端末で招待状を開いたことがあれば、ゲストが迷わず戻れるよう招待状の券を先に出す（G5）
 */
export function TopEntry({ callbackURL }: { callbackURL: string }) {
  const token = useGuestToken();
  const summary = useGuestInvitationSummary(token);

  return (
    <div className="flex flex-1 flex-col gap-[18px] lg:flex-none">
      {token && summary ? (
        <GuestInvitationTicket
          token={token}
          summary={summary}
          onDismiss={() => forgetGuestToken(token)}
        />
      ) : (
        <ul className="flex flex-col gap-1.5 lg:hidden">
          {FEATURES.map((f) => (
            <li key={f.label} className="flex items-center gap-2.5">
              <span className="shrink-0 rounded-full bg-wine px-2.5 py-0.5 font-bold text-ticket text-xs">
                {f.label}
              </span>
              <span className="text-[13px] text-ink2">{f.text}</span>
            </li>
          ))}
        </ul>
      )}
      <section
        aria-labelledby="sign-in-title"
        className="mt-auto flex flex-col gap-2 lg:mt-0 lg:gap-3.5 lg:rounded-[10px] lg:bg-ticket lg:p-7"
      >
        <h2
          id="sign-in-title"
          className={
            token
              ? "text-ink2 text-xs lg:font-bold lg:text-ink lg:text-lg"
              : "sr-only lg:not-sr-only lg:font-bold lg:text-lg"
          }
        >
          主催者・出演者の方
        </h2>
        <SignInButton
          callbackURL={callbackURL}
          variant={token ? "outline" : "default"}
        />
        <p className="text-ink2 text-xs">
          招待状を受け取ったゲストの方はログイン不要です。届いたリンクから開いてください。
        </p>
      </section>
    </div>
  );
}
