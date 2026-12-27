import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEpochTime } from "@/lib/format";
import type { Attendee } from "@/lib/reception";
import { css } from "@/styled-system/css";
import { eyebrow, linkStyle } from "./reception-parts";

/**
 * 終了後の後追い（M9-finished）。カメラを主役にせず、来場の記録がない人を 1 人 1 行で出し、
 * その場で記録する。名前で探すと記録済みの人も出し、行から取り消せる（K6）。
 */
export function FollowupList({
  query,
  people,
  attendeeCount,
  notCheckedInCount,
  pendingKeys,
  onQueryChange,
  onCheckIn,
  onUndo,
  onScan,
}: {
  query: string;
  /** filterAttendees の結果 */
  people: Attendee[];
  /** 出席の回答をした人（同伴者を含む）の数 */
  attendeeCount: number;
  notCheckedInCount: number;
  pendingKeys: ReadonlySet<string>;
  onQueryChange: (q: string) => void;
  onCheckIn: (person: Attendee) => void;
  onUndo: (person: Attendee) => void;
  onScan: () => void;
}) {
  const trimmed = query.trim();
  return (
    <div
      className={css({
        display: "flex",
        flex: { base: "1", md: "none" },
        flexDirection: "column",
        gap: { base: "3", md: "18px" },
        px: { base: "18px", md: "8" },
        mx: { md: "6" },
        mb: { md: "6" },
        maxW: { md: "900px" },
        borderRadius: { md: "xl" },
        bg: { md: "ticket" },
        py: { md: "6" },
      })}
    >
      <Notice tone="info" css={css.raw({ bg: { md: "paper" } })}>
        発表会は終了しました。来場の記録と取り消しはできます。会費は受け取れません。
      </Notice>
      <div
        className={css({
          display: "flex",
          flexDirection: { base: "column", md: "row" },
          gap: "2.5",
          alignItems: { md: "center" },
          justifyContent: { md: "space-between" },
        })}
      >
        <span className={css(eyebrow)}>
          Not checked in ・ {notCheckedInCount}
        </span>
        <div
          className={css({ display: "flex", alignItems: "center", gap: "2.5" })}
        >
          <div
            className={css({
              display: "flex",
              minW: "0",
              flex: { base: "1", md: "none" },
              w: { md: "260px" },
            })}
          >
            <Input
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="名前で探す（記録済みも含む）"
              aria-label="名前で探す（記録済みも含む）"
            />
          </div>
          <div className={css({ display: { base: "flex", mdDown: "none" } })}>
            <Button variant="outline" onClick={onScan}>
              QR で記録
            </Button>
          </div>
        </div>
      </div>

      {people.length === 0 ? (
        trimmed === "" ? (
          attendeeCount === 0 ? (
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "1",
                py: "4",
              })}
            >
              <p className={css({ fontWeight: "bold" })}>
                出席の回答をした人はいません。
              </p>
            </div>
          ) : (
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "1",
                py: "4",
              })}
            >
              <p className={css({ fontWeight: "bold" })}>
                未来場の出席者はいません。
              </p>
              <p className={css({ fontSize: "13px", color: "ink2" })}>
                出席の全員について、来場を記録しました。
              </p>
            </div>
          )
        ) : (
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "1",
              py: "4",
            })}
          >
            <p className={css({ fontWeight: "bold" })}>
              「{trimmed}」に当てはまる出席者はいません
            </p>
            <p className={css({ fontSize: "13px", color: "ink2" })}>
              同伴者の名前でも探せます。名字の一部で試してください。
            </p>
          </div>
        )
      ) : (
        <ul
          className={css({
            display: "flex",
            flexDirection: "column",
            borderRadius: { base: "10px", md: "0" },
            bg: { base: "ticket", md: "transparent" },
            px: { base: "3.5", md: "0" },
          })}
        >
          {people.map((p) => {
            const pending = pendingKeys.has(p.key);
            return (
              <li
                key={p.key}
                className={css({
                  display: { base: "flex", md: "grid" },
                  minH: "52px",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "2.5",
                  borderColor: "rule",
                  borderBottomWidth: "1px",
                  borderStyle: { base: "dotted", md: "solid" },
                  py: "1.5",
                  _last: { borderBottomWidth: "0" },
                  gridTemplateColumns: {
                    md: "minmax(0, 1fr) minmax(0, 1.6fr) auto",
                  },
                })}
              >
                <span
                  className={css({
                    display: { base: "flex", md: "contents" },
                    minW: "0",
                    flexDirection: "column",
                  })}
                >
                  <span className={css({ overflowWrap: "break-word" })}>
                    {p.name}
                  </span>
                  <span
                    className={css({
                      fontSize: { base: "12px", md: "13px" },
                      color: "ink2",
                    })}
                  >
                    {p.companionOf && `${p.companionOf} さんの同伴 ・ `}
                    招待: {p.inviter}
                  </span>
                </span>
                {p.checkedIn ? (
                  <span
                    className={css({
                      display: "flex",
                      flex: "none",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: "2",
                      fontSize: "12px",
                      color: "ink2",
                    })}
                  >
                    {p.checkedInAt !== null && (
                      <span className={css({ textStyle: "num" })}>
                        {formatEpochTime(p.checkedInAt)}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onUndo(p)}
                      aria-label={`${p.name}の来場の記録を取り消す`}
                      className={css(linkStyle)}
                    >
                      取り消す
                    </button>
                  </span>
                ) : (
                  <div
                    className={css({
                      display: "flex",
                      flex: "none",
                      justifySelf: "flex-end",
                    })}
                  >
                    <Button
                      size="sm"

                      disabled={pending}
                      aria-busy={pending}
                      aria-label={`${p.name}の来場を記録`}
                      onClick={() => onCheckIn(p)}
                    >
                      {pending ? "記録しています…" : "来場を記録"}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
