import type { Metadata } from "next";
import { Suspense } from "react";
import { requireSessionForRender } from "@/lib/session";
import { css } from "@/styled-system/css";
import { CreateEventForm } from "../_components/create-event-form";

export const metadata: Metadata = { title: "発表会を作る" };

/** M2 イベント作成（作った人が主催者になり、下書きで始まる） */
export default function NewEventPage() {
  return (
    <main
      className={css({
        minH: "100dvh",
        bg: { md: "ticket" },
        pb: { md: "10" },
      })}
    >
      <Suspense fallback={null}>
        <SignInGate />
      </Suspense>
      <CreateEventForm />
    </main>
  );
}

/** 未ログインならトップへ。フォームは静的に先に出す */
async function SignInGate() {
  await requireSessionForRender("/events/new");
  return null;
}
