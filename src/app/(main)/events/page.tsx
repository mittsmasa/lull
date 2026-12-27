import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/app/(main)/_components/account-menu";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { Button } from "@/components/ui/button";
import { getEventsByUserId } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { EventList } from "./_components/event-list";

export const metadata: Metadata = { title: "イベント一覧" };

/** M1 イベント一覧 */
export default function EventsPage() {
  return (
    <PageTransition>
      <main className="min-h-dvh md:bg-ticket">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-4 px-[18px] pb-10 md:gap-[18px] md:px-9 md:pt-7">
          <header className="flex min-h-14 items-center gap-2.5 md:min-h-0">
            <h1 className="flex-1 font-cond text-[28px] text-wine tracking-[0.04em] md:text-[40px]">
              Lull<span className="sr-only"> イベント一覧</span>
            </h1>
            <div className="flex md:hidden">
              <Button asChild size="sm">
                <Link href="/events/new">作る</Link>
              </Button>
            </div>
            <div className="hidden md:flex">
              <Button asChild>
                <Link href="/events/new">発表会を作る</Link>
              </Button>
            </div>
            <AccountMenu />
          </header>
          <PageReveal fallback={<EventListSkeleton />}>
            <EventListContent />
          </PageReveal>
        </div>
      </main>
    </PageTransition>
  );
}

async function EventListContent() {
  const session = await requireSessionForRender();
  const events = await getEventsByUserId(session.user.id);
  return <EventList events={events} />;
}

/**
 * 一覧の骨格。EventList と同じく小見出し（Upcoming）の下にカードを 2 枚並べる。
 * 1 枚目は座席のメーター付き（公開中）、2 枚目はメーター無し（下書き）の形
 */
function EventListSkeleton() {
  return (
    <LoadingRegion subject="発表会" className="flex flex-col gap-3">
      <TextBone text="font-cond text-[15px]" className="w-20" />
      <div className="grid gap-2.5 md:grid-cols-2 md:gap-4">
        {["w-2/3", "w-1/2"].map((w, i) => (
          <div
            key={w}
            className="flex flex-col gap-2.5 rounded-[10px] bg-ticket p-4 md:bg-paper"
          >
            <div className="flex items-center justify-between gap-2.5">
              <Bone className="h-[22px] w-14 rounded-full" />
              <Bone className="h-[22px] w-11 rounded-full" />
            </div>
            <TextBone text="text-base leading-snug" className={w} />
            <div className="mt-auto flex items-center justify-between gap-3 text-xs">
              <TextBone className="w-36" />
              <TextBone className="w-20" />
            </div>
            {i === 0 && <Bone className="h-2 w-full" />}
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
