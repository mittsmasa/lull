"use client";

import Link from "next/link";
import { useState } from "react";
import { Meter } from "@/components/lull/meter";
import { NAV_FORWARD } from "@/components/lull/transitions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EventStatus, MemberRole } from "@/db/schema";
import { selectEventCardFigure } from "@/lib/event-home";
import { eventPath } from "@/lib/event-routes";
import { statusLabels, statusVariants } from "@/lib/event-status";
import { formatDateDot, formatTime } from "@/lib/format";

export type EventListItem = {
  id: string;
  name: string;
  startDatetime: string;
  status: EventStatus;
  role: MemberRole;
  totalSeats: number | null;
  programCount: number;
  attendeeCount: number;
  checkedInCount: number;
};

const eyebrow = "font-cond text-[15px] tracking-[0.04em]";

/**
 * イベント一覧（M1）。これからの発表会を上に、終わったものは下に畳む。
 * 並びは getEventsByUserId の順（未終了は日付の昇順、終了は降順）をそのまま使う。
 */
export function EventList({ events }: { events: EventListItem[] }) {
  const [showPast, setShowPast] = useState(false);
  if (events.length === 0) return <NoEvents />;

  const upcoming = events.filter((e) => e.status !== "finished");
  const past = events.filter((e) => e.status === "finished");

  return (
    <div className="flex flex-col gap-3">
      {upcoming.length > 0 && (
        <section aria-labelledby="events-upcoming" className="contents">
          <h2
            id="events-upcoming"
            className={`${eyebrow} text-wine md:text-ink2`}
          >
            Upcoming
          </h2>
          <EventGrid events={upcoming} />
        </section>
      )}
      {past.length > 0 && (
        <section
          aria-labelledby="events-past"
          className="mt-2 flex flex-col gap-3"
        >
          <h2 id="events-past" className={`${eyebrow} text-ink2`}>
            Past ・ <span className="font-num">{past.length}</span>
          </h2>
          {showPast && <EventGrid events={past} />}
          <div className="flex self-start">
            <Button
              variant="quietLink"
              aria-expanded={showPast}
              onClick={() => setShowPast((v) => !v)}
            >
              {showPast
                ? "終わった発表会を隠す"
                : `終わった発表会（${past.length}）を表示`}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function EventGrid({ events }: { events: EventListItem[] }) {
  return (
    <ul className="grid gap-2.5 md:grid-cols-2 md:gap-4">
      {events.map((event) => (
        <li key={event.id}>
          <EventCard event={event} />
        </li>
      ))}
    </ul>
  );
}

function EventCard({ event }: { event: EventListItem }) {
  const figure = selectEventCardFigure(event);
  return (
    <Link
      href={eventPath(event.id)}
      transitionTypes={[NAV_FORWARD]}
      className="flex h-full flex-col gap-2.5 rounded-[10px] bg-ticket p-4 transition-shadow hover:shadow-[inset_0_0_0_1.5px_var(--l-line)] md:bg-paper"
    >
      <div className="flex items-center justify-between gap-2.5">
        <Badge variant={statusVariants[event.status]}>
          {statusLabels[event.status]}
        </Badge>
        <Badge variant="no">
          {event.role === "organizer" ? "主催" : "出演"}
        </Badge>
      </div>
      <span className="font-bold text-base leading-snug [overflow-wrap:anywhere]">
        {event.name}
      </span>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-ink2 text-xs">
        <span className="font-num">
          {formatDateDot(event.startDatetime)} {formatTime(event.startDatetime)}
        </span>
        <span>
          {figure.label} <span className="font-num">{figure.value}</span>{" "}
          {figure.unit}
        </span>
      </div>
      {figure.meter && (
        <Meter
          value={figure.meter.value}
          max={figure.meter.max}
          label={figure.meter.label}
        />
      )}
    </Link>
  );
}

function NoEvents() {
  return (
    <div className="flex flex-col items-start gap-2.5 pt-12 pb-7">
      <span className={`${eyebrow} text-wine`}>No events yet</span>
      <p className="font-bold text-xl leading-snug">
        参加している発表会はありません
      </p>
      <p className="text-[13px] text-ink2">
        主催するなら、ここから作成できます。出演するなら、主催者から届く参加リンクを開いてください。
      </p>
      <div className="mt-2 flex w-full md:w-auto">
        <Button asChild width="full">
          <Link href="/events/new">発表会を作る</Link>
        </Button>
      </div>
    </div>
  );
}
