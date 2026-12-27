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
import { css } from "@/styled-system/css";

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

const eyebrow = css.raw({
  textStyle: "cond",
  fontSize: "15px",
  letterSpacing: "0.04em",
});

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
    <div
      className={css({ display: "flex", flexDirection: "column", gap: "3" })}
    >
      {upcoming.length > 0 && (
        <section
          aria-labelledby="events-upcoming"
          className={css({ display: "contents" })}
        >
          <h2
            id="events-upcoming"
            className={css(eyebrow, { color: { base: "wine", md: "ink2" } })}
          >
            Upcoming
          </h2>
          <EventGrid events={upcoming} />
        </section>
      )}
      {past.length > 0 && (
        <section
          aria-labelledby="events-past"
          className={css({
            mt: "2",
            display: "flex",
            flexDirection: "column",
            gap: "3",
          })}
        >
          <h2 id="events-past" className={css(eyebrow, { color: "ink2" })}>
            Past ・{" "}
            <span className={css({ textStyle: "num" })}>{past.length}</span>
          </h2>
          {showPast && <EventGrid events={past} />}
          <div className={css({ display: "flex", alignSelf: "flex-start" })}>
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
    <ul
      className={css({
        display: "grid",
        gap: { base: "2.5", md: "4" },
        gridTemplateColumns: { md: "repeat(2, minmax(0, 1fr))" },
      })}
    >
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
      className={css({
        display: "flex",
        h: "full",
        flexDirection: "column",
        gap: "2.5",
        borderRadius: "10px",
        bg: { base: "ticket", md: "paper" },
        p: "4",
        transition: "shadow",
        _hover: { shadow: "inset 0 0 0 1.5px var(--l-line)" },
      })}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2.5",
        })}
      >
        <Badge variant={statusVariants[event.status]}>
          {statusLabels[event.status]}
        </Badge>
        <Badge variant="no">
          {event.role === "organizer" ? "主催" : "出演"}
        </Badge>
      </div>
      <span
        className={css({
          fontWeight: "bold",
          fontSize: "base",
          lineHeight: "1.375",
          overflowWrap: "anywhere",
        })}
      >
        {event.name}
      </span>
      <div
        className={css({
          mt: "auto",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gapX: "3",
          gapY: "1",
          color: "ink2",
          fontSize: "xs",
        })}
      >
        <span className={css({ textStyle: "num" })}>
          {formatDateDot(event.startDatetime)} {formatTime(event.startDatetime)}
        </span>
        <span>
          {figure.label}{" "}
          <span className={css({ textStyle: "num" })}>{figure.value}</span>{" "}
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
    <div
      className={css({
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: "2.5",
        pt: "12",
        pb: "7",
      })}
    >
      <span className={css(eyebrow, { color: "wine" })}>No events yet</span>
      <p
        className={css({
          fontWeight: "bold",
          fontSize: "xl",
          lineHeight: "1.375",
        })}
      >
        参加している発表会はありません
      </p>
      <p className={css({ fontSize: "13px", color: "ink2" })}>
        主催するなら、ここから作成できます。出演するなら、主催者から届く参加リンクを開いてください。
      </p>
      <div
        className={css({
          mt: "2",
          display: "flex",
          w: { base: "full", md: "auto" },
        })}
      >
        <Button asChild width="full">
          <Link href="/events/new">発表会を作る</Link>
        </Button>
      </div>
    </div>
  );
}
