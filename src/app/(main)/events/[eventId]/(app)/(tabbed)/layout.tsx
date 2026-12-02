import { Suspense } from "react";
import { TabBarFallback, TopBarFallback } from "../../_components/event-nav";
import { NavPart } from "../../_components/nav-part";

/** モバイルの上部バー（イベント名・設定・⋯）と下部タブ（ホーム〜受付） */
export default function EventTabbedLayout({
  children,
  params,
}: LayoutProps<"/events/[eventId]">) {
  return (
    <>
      <div className="md:hidden">
        <Suspense fallback={<TopBarFallback />}>
          <NavPart params={params} part="top" />
        </Suspense>
      </div>
      <main className="flex-1 pb-[calc(68px+env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </main>
      <div className="md:hidden">
        <Suspense fallback={<TabBarFallback />}>
          <NavPart params={params} part="tab" />
        </Suspense>
      </div>
    </>
  );
}
