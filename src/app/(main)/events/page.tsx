import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/app/(main)/_components/account-menu";
import { Bone, LoadingRegion } from "@/components/lull/skeleton";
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
            <Button asChild size="sm" className="md:hidden">
              <Link href="/events/new">作る</Link>
            </Button>
            <Button asChild className="hidden md:inline-flex">
              <Link href="/events/new">発表会を作る</Link>
            </Button>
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

function EventListSkeleton() {
  return (
    <LoadingRegion
      subject="発表会"
      className="grid gap-2.5 md:grid-cols-2 md:gap-4"
    >
      {["a", "b"].map((key) => (
        <div
          key={key}
          className="flex h-[120px] flex-col gap-3 rounded-[10px] bg-ticket p-4 md:bg-paper"
        >
          <Bone className="h-[22px] w-16 rounded-full" />
          <Bone className="w-2/3" />
          <Bone className="h-3 w-1/2" />
        </div>
      ))}
    </LoadingRegion>
  );
}
