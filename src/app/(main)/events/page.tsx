import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountMenu } from "@/app/(main)/_components/account-menu";
import { Button } from "@/components/ui/button";
import { getEventsByUserId } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { EventList } from "./_components/event-list";

export const metadata: Metadata = { title: "イベント一覧" };

/** M1 イベント一覧 */
export default function EventsPage() {
  return (
    <main className="min-h-dvh md:bg-ticket">
      <div className="mx-auto flex max-w-[1040px] flex-col gap-4 px-[18px] pb-10 md:gap-[18px] md:px-9 md:pt-7">
        <header className="flex min-h-14 items-center gap-2.5 md:min-h-0">
          <h1 className="flex-1 font-cond text-[28px] text-wine tracking-[0.04em] md:text-[40px]">
            Lull<span className="sr-only"> イベント一覧</span>
          </h1>
          <Button asChild size="sm" className="md:hidden">
            <Link href="/events/new">作る</Link>
          </Button>
          <Button asChild className="hidden md:inline-flex">
            <Link href="/events/new">発表会を作る</Link>
          </Button>
          <AccountMenu />
        </header>
        <Suspense fallback={<EventListSkeleton />}>
          <EventListContent />
        </Suspense>
      </div>
    </main>
  );
}

async function EventListContent() {
  const session = await requireSessionForRender();
  const events = await getEventsByUserId(session.user.id);
  return <EventList events={events} />;
}

function EventListSkeleton() {
  return (
    <div
      role="status"
      aria-label="読み込んでいます"
      className="grid gap-2.5 md:grid-cols-2 md:gap-4"
    >
      {["a", "b"].map((key) => (
        <div
          key={key}
          className="flex h-[120px] flex-col gap-3 rounded-[10px] bg-ticket p-4 md:bg-paper"
        >
          <span className="h-[22px] w-16 animate-pulse rounded-full bg-rule motion-reduce:animate-none" />
          <span className="h-4 w-2/3 animate-pulse rounded bg-rule motion-reduce:animate-none" />
          <span className="h-3 w-1/2 animate-pulse rounded bg-rule motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  );
}
