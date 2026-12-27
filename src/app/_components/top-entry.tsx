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
import {
  type GuestSummaryVerdict,
  resolveGuestSummary,
} from "@/lib/guest-summary";
import { client } from "@/lib/rpc";
import { css } from "@/styled-system/css";

const FEATURES = [
  { label: "招待", text: "ゲストにリンクを送り、出欠と人数を集める" },
  { label: "座席", text: "残席と入金を、出演者と一緒に見守る" },
  { label: "受付", text: "当日は QR を読んで、来場を記録する" },
] as const;

// この端末で開いた招待状の token（localStorage）。サーバーでは読めないので null
const useGuestToken = () =>
  useSyncExternalStore(subscribeGuestToken, getGuestToken, () => null);

/**
 * 券に出すイベント名と開演日時を token から取る。判定は resolveGuestSummary が決め、
 * forget なら token を端末から忘れて券を出さない（忘れられない端末でも出さない）
 */
function useGuestInvitationSummary(
  token: string | null,
): GuestInvitationSummary | null {
  // どの token の結果かを一緒に持ち、token が変わったら読み込み中に戻す
  const [result, setResult] = useState<{
    token: string;
    verdict: GuestSummaryVerdict;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void resolveGuestSummary(() =>
      client.api.invitations[":token"].summary.$get(
        { param: { token } },
        { init: { signal: controller.signal } },
      ),
    ).then((verdict) => {
      if (controller.signal.aborted) return;
      setResult({ token, verdict });
      if (verdict.state === "forget") forgetGuestToken(token);
    });
    return () => controller.abort();
  }, [token]);

  if (!token) return null;
  if (result?.token !== token) return { state: "loading" };
  return result.verdict.state === "forget" ? null : result.verdict;
}

/**
 * トップの入口。主催者・出演者は Google でログイン。
 * この端末で招待状を開いたことがあれば、ゲストが迷わず戻れるよう招待状の券を先に出す（G5）
 */
export function TopEntry({ callbackURL }: { callbackURL: string }) {
  const token = useGuestToken();
  const summary = useGuestInvitationSummary(token);

  return (
    <div
      className={css({
        display: "flex",
        flex: { base: "1", lg: "none" },
        flexDirection: "column",
        gap: "18px",
      })}
    >
      {token && summary ? (
        <GuestInvitationTicket
          token={token}
          summary={summary}
          onDismiss={() => forgetGuestToken(token)}
        />
      ) : (
        <ul
          className={css({
            display: { base: "flex", lg: "none" },
            flexDirection: "column",
            gap: "1.5",
          })}
        >
          {FEATURES.map((f) => (
            <li
              key={f.label}
              className={css({
                display: "flex",
                alignItems: "center",
                gap: "2.5",
              })}
            >
              <span
                className={css({
                  flexShrink: "0",
                  borderRadius: "full",
                  bg: "wine",
                  px: "2.5",
                  py: "0.5",
                  fontWeight: "bold",
                  color: "ticket",
                  fontSize: "xs",
                })}
              >
                {f.label}
              </span>
              <span className={css({ fontSize: "13px", color: "ink2" })}>
                {f.text}
              </span>
            </li>
          ))}
        </ul>
      )}
      <section
        aria-labelledby="sign-in-title"
        className={css({
          mt: { base: "auto", lg: "0" },
          display: "flex",
          flexDirection: "column",
          gap: { base: "2", lg: "3.5" },
          borderRadius: { lg: "10px" },
          bg: { lg: "ticket" },
          p: { lg: "7" },
        })}
      >
        <h2
          id="sign-in-title"
          className={css(
            token
              ? {
                  color: { base: "ink2", lg: "ink" },
                  fontSize: { base: "xs", lg: "lg" },
                  fontWeight: { lg: "bold" },
                }
              : {
                  srOnly: { base: true, lg: false },
                  fontWeight: { lg: "bold" },
                  fontSize: { lg: "lg" },
                },
          )}
        >
          主催者・出演者の方
        </h2>
        <SignInButton
          callbackURL={callbackURL}
          variant={token ? "outline" : "default"}
        />
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          招待状を受け取ったゲストの方はログイン不要です。届いたリンクから開いてください。
        </p>
      </section>
    </div>
  );
}
