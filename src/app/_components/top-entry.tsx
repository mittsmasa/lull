"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { SignInButton } from "@/app/_components/sign-in-button";
import { getGuestToken } from "@/components/guest-token-store";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Button } from "@/components/ui/button";

const FEATURES = [
  { label: "招待", text: "ゲストにリンクを送り、出欠と人数を集める" },
  { label: "座席", text: "残席と入金を、出演者と一緒に見守る" },
  { label: "受付", text: "当日は QR を読んで、来場を記録する" },
] as const;

// この端末で開いた招待状の token（localStorage）。サーバーでは読めないので null
const subscribe = () => () => {};
const useGuestToken = () =>
  useSyncExternalStore(subscribe, getGuestToken, () => null);

/**
 * トップの入口。主催者・出演者は Google でログイン。
 * この端末で招待状を開いたことがあれば、ゲストが迷わず戻れるよう招待状の券を先に出す（G5）
 */
export function TopEntry({ callbackURL }: { callbackURL: string }) {
  const token = useGuestToken();

  return (
    <div className="flex flex-1 flex-col gap-[18px] lg:flex-none">
      {token ? (
        <section
          aria-labelledby="guest-card-title"
          className="flex flex-col gap-2.5"
        >
          <p className="text-[13px] text-ink2">この端末で開いた招待状</p>
          <Ticket tilt raised>
            <div className="flex flex-col gap-1 px-4 py-3.5">
              <span className="self-start bg-wine px-2 font-num text-[10px] text-ticket uppercase leading-5 tracking-[0.08em]">
                Invitation
              </span>
              <h2 id="guest-card-title" className="font-bold text-base">
                受け取った招待状
              </h2>
            </div>
            <TicketCut />
            <div className="px-4 py-3.5">
              <Button asChild size="invite" className="w-full">
                <Link href={`/i/${token}`}>招待状を開く</Link>
              </Button>
            </div>
          </Ticket>
        </section>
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
