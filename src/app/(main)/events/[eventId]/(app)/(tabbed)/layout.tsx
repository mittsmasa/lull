import { Suspense } from "react";
import { css } from "@/styled-system/css";
import { TabBarFallback, TopBarFallback } from "../../_components/event-nav";
import { NavPart } from "../../_components/nav-part";

/** モバイルの上部バー（イベント名・設定・⋯）と下部タブ（ホーム〜受付） */
export default function EventTabbedLayout({
  children,
  params,
}: LayoutProps<"/events/[eventId]">) {
  return (
    <>
      <div className={css({ display: { md: "none" } })}>
        <Suspense fallback={<TopBarFallback />}>
          <NavPart params={params} part="top" />
        </Suspense>
      </div>
      <main
        className={css({
          flex: "1",
          pb: { base: "calc(68px + env(safe-area-inset-bottom))", md: "0" },
        })}
      >
        {children}
      </main>
      <div className={css({ display: { md: "none" } })}>
        <Suspense fallback={<TabBarFallback />}>
          <NavPart params={params} part="tab" />
        </Suspense>
      </div>
    </>
  );
}
