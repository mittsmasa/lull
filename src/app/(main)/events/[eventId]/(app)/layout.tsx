import { Suspense } from "react";
import { PageTransition } from "@/components/lull/transitions";
import { css } from "@/styled-system/css";
import { SideNavFallback } from "../_components/event-nav";
import { NavPart } from "../_components/nav-part";

/**
 * イベント内の画面の枠（PC のサイドバー）。
 * モバイルの上部バーと下部タブは (tabbed) の layout が持つ。設定はこの外側の枠だけを使い、
 * 上部バー（戻る・保存）を自分で持つ。
 * 受付は全画面のため、この layout の外（`[eventId]/(fullscreen)/reception`）に置く。
 */
export default function EventAppLayout({
  children,
  params,
}: LayoutProps<"/events/[eventId]">) {
  return (
    <PageTransition>
      <div className={css({ minH: "100dvh", display: { md: "flex" } })}>
        <div
          className={css({
            position: "sticky",
            top: "0",
            display: { base: "none", md: "block" },
            h: "100dvh",
            w: "232px",
            flex: "none",
            overflowY: "auto",
            bg: "paper",
          })}
        >
          <Suspense fallback={<SideNavFallback />}>
            <NavPart params={params} part="side" />
          </Suspense>
        </div>
        <div
          className={css({
            display: "flex",
            minW: "0",
            flex: "1",
            flexDirection: "column",
            bg: { md: "ticket" },
          })}
        >
          {children}
        </div>
      </div>
    </PageTransition>
  );
}
