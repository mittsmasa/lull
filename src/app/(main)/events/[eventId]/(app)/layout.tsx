import { Suspense } from "react";
import { PageTransition } from "@/components/lull/transitions";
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
      <div className="min-h-dvh md:flex">
        <div className="sticky top-0 hidden h-dvh w-[232px] flex-none overflow-y-auto bg-paper md:block">
          <Suspense fallback={<SideNavFallback />}>
            <NavPart params={params} part="side" />
          </Suspense>
        </div>
        <div className="flex min-w-0 flex-1 flex-col md:bg-ticket">
          {children}
        </div>
      </div>
    </PageTransition>
  );
}
