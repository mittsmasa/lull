"use client";

import { EmptyState } from "@/components/lull/empty-state";
import { Button } from "@/components/ui/button";
import { css } from "@/styled-system/css";

/** 想定していない失敗（通信切れなど）で画面ごと落ちたときに出す */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main
      className={css({
        mx: "auto",
        display: "flex",
        minH: "100svh",
        maxW: "28rem",
        alignItems: "center",
        px: "5",
      })}
    >
      <EmptyState
        title="画面を表示できませんでした。"
        description="通信が切れたか、一時的な問題が起きています。電波のよい場所で、もう一度お試しください。"
        action={<Button onClick={reset}>もう一度読み込む</Button>}
      />
    </main>
  );
}
