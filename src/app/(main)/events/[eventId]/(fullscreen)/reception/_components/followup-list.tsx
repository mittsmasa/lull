import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEpochTime } from "@/lib/format";
import type { Attendee } from "@/lib/reception";
import { eyebrow, linkClass } from "./reception-parts";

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
    <div className="flex flex-1 flex-col gap-3 px-[18px] md:mx-6 md:flex-none md:mb-6 md:max-w-[900px] md:gap-[18px] md:rounded-xl md:bg-ticket md:px-8 md:py-6">
      <Notice tone="info" className="md:bg-paper">
        発表会は終了しました。来場の記録と取り消しはできます。会費は受け取れません。
      </Notice>
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <span className={eyebrow}>Not checked in ・ {notCheckedInCount}</span>
        <div className="flex items-center gap-2.5">
          <div className="flex min-w-0 flex-1 md:w-[260px] md:flex-none">
            <Input
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="名前で探す（記録済みも含む）"
              aria-label="名前で探す（記録済みも含む）"
            />
          </div>
          <div className="flex max-md:hidden">
            <Button variant="outline" onClick={onScan}>
              QR で記録
            </Button>
          </div>
        </div>
      </div>

      {people.length === 0 ? (
        trimmed === "" ? (
          attendeeCount === 0 ? (
            <div className="flex flex-col gap-1 py-4">
              <p className="font-bold">出席の回答をした人はいません。</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1 py-4">
              <p className="font-bold">未来場の出席者はいません。</p>
              <p className="text-[13px] text-ink2">
                出席の全員について、来場を記録しました。
              </p>
            </div>
          )
        ) : (
          <div className="flex flex-col gap-1 py-4">
            <p className="font-bold">
              「{trimmed}」に当てはまる出席者はいません
            </p>
            <p className="text-[13px] text-ink2">
              同伴者の名前でも探せます。名字の一部で試してください。
            </p>
          </div>
        )
      ) : (
        <ul className="flex flex-col rounded-[10px] bg-ticket px-3.5 md:rounded-none md:bg-transparent md:px-0">
          {people.map((p) => {
            const pending = pendingKeys.has(p.key);
            return (
              <li
                key={p.key}
                className="flex min-h-[52px] items-center justify-between gap-2.5 border-rule border-b border-dotted py-1.5 last:border-b-0 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] md:border-solid"
              >
                <span className="flex min-w-0 flex-col md:contents">
                  <span className="break-words">{p.name}</span>
                  <span className="text-[12px] text-ink2 md:text-[13px]">
                    {p.companionOf && `${p.companionOf} さんの同伴 ・ `}
                    招待: {p.inviter}
                  </span>
                </span>
                {p.checkedIn ? (
                  <span className="flex flex-none items-center justify-end gap-2 text-[12px] text-ink2">
                    {p.checkedInAt !== null && (
                      <span className="font-num">
                        {formatEpochTime(p.checkedInAt)}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onUndo(p)}
                      aria-label={`${p.name}の来場の記録を取り消す`}
                      className={linkClass}
                    >
                      取り消す
                    </button>
                  </span>
                ) : (
                  <div className="flex flex-none justify-self-end">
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
