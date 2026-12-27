import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/app/(main)/_components/account-menu";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { PageReveal, PageTransition } from "@/components/lull/transitions";
import { Button } from "@/components/ui/button";
import { getEventsByUserId } from "@/lib/queries/events";
import { requireSessionForRender } from "@/lib/session";
import { css } from "@/styled-system/css";
import { EventList } from "./_components/event-list";

export const metadata: Metadata = { title: "イベント一覧" };

/** M1 イベント一覧 */
export default function EventsPage() {
  return (
    <PageTransition>
      <main className={css({ minH: "100dvh", bg: { md: "ticket" } })}>
        <div
          className={css({
            mx: "auto",
            display: "flex",
            maxW: "1040px",
            flexDirection: "column",
            gap: { base: "4", md: "18px" },
            px: { base: "18px", md: "9" },
            pb: "10",
            pt: { md: "7" },
          })}
        >
          <header
            className={css({
              display: "flex",
              minH: { base: "14", md: "0" },
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <h1
              className={css({
                flex: "1",
                textStyle: "cond",
                fontSize: { base: "28px", md: "40px" },
                color: "wine",
                letterSpacing: "0.04em",
              })}
            >
              Lull<span className={css({ srOnly: true })}> イベント一覧</span>
            </h1>
            <div className={css({ display: { base: "flex", md: "none" } })}>
              <Button asChild size="sm">
                <Link href="/events/new">作る</Link>
              </Button>
            </div>
            <div className={css({ display: { base: "none", md: "flex" } })}>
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
    <LoadingRegion
      subject="発表会"
      css={css.raw({ display: "flex", flexDirection: "column", gap: "3" })}
    >
      <TextBone
        text={css.raw({ textStyle: "cond", fontSize: "15px" })}
        css={css.raw({ w: "20" })}
      />
      <div
        className={css({
          display: "grid",
          gap: { base: "2.5", md: "4" },
          gridTemplateColumns: { md: "repeat(2, minmax(0, 1fr))" },
        })}
      >
        {[
          { key: "a", w: css.raw({ w: "66.6667%" }) },
          { key: "b", w: css.raw({ w: "50%" }) },
        ].map(({ key, w }, i) => (
          <div
            key={key}
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "2.5",
              borderRadius: "10px",
              bg: { base: "ticket", md: "paper" },
              p: "4",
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
              <Bone
                css={css.raw({ h: "22px", w: "14", borderRadius: "full" })}
              />
              <Bone
                css={css.raw({ h: "22px", w: "11", borderRadius: "full" })}
              />
            </div>
            <TextBone
              text={css.raw({ fontSize: "base", lineHeight: "1.375" })}
              css={w}
            />
            <div
              className={css({
                mt: "auto",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
                fontSize: "xs",
              })}
            >
              <TextBone css={css.raw({ w: "36" })} />
              <TextBone css={css.raw({ w: "20" })} />
            </div>
            {i === 0 && <Bone css={css.raw({ h: "2", w: "full" })} />}
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
