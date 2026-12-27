import { EmptyState } from "@/components/lull/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  groupTitle,
  receptionErrorCopy,
  type SearchHit,
} from "@/lib/reception";
import { cn } from "@/lib/utils";
import { eyebrow, linkClass, ScanAlert } from "./reception-parts";

const blockLabel = {
  declined: { text: "欠席", variant: "no" },
  pending: { text: "未回答", variant: "wait" },
  invalidated: { text: "無効", variant: "off" },
} as const;

/**
 * 名前で探す（M9-search）。本人と同伴者のどちらの名前でも引ける。
 * 欠席・未回答・無効も薄く出し、押すと記録できない理由を見せる（K7）。
 */
export function NameSearch({
  query,
  hits,
  blocked,
  onQueryChange,
  onCancel,
  onOpen,
  onBlocked,
}: {
  query: string;
  hits: SearchHit[];
  /** 押した欠席・未回答・無効の招待（理由を出す） */
  blocked: SearchHit | null;
  onQueryChange: (q: string) => void;
  onCancel: () => void;
  onOpen: (invitationId: string) => void;
  onBlocked: (hit: SearchHit) => void;
}) {
  const trimmed = query.trim();
  return (
    <div className="flex flex-1 flex-col md:gap-3.5">
      <div className="flex min-h-14 items-center gap-2.5 px-[18px] py-3.5 md:p-0">
        <div className="flex min-w-0 flex-1">
          <Input
            type="text"
            enterKeyHint="search"
            value={query}
            autoFocus
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="名前で探す（同伴者の名前でも）"
            aria-label="出席者の名前"
          />
        </div>
        <button
          type="button"
          onClick={onCancel}
          className={cn(linkClass, "md:hidden")}
        >
          キャンセル
        </button>
        <div className="flex max-md:hidden">
          <Button variant="outline" onClick={onCancel}>
            カメラに戻る
          </Button>
        </div>
      </div>

      {blocked?.blockCode && (
        <div className="px-[18px] pb-2 md:p-0">
          <ScanAlert title={receptionErrorCopy[blocked.blockCode].title}>
            {blocked.item.guestName ?? "名前未登録"}さん ・ 招待:{" "}
            {blocked.item.inviterDisplayName}。
            {receptionErrorCopy[blocked.blockCode].hint}
          </ScanAlert>
        </div>
      )}

      {trimmed === "" ? (
        <EmptyState
          title="名前の一部を入れてください"
          description="本人と同伴者のどちらの名前でも探せます。欠席・未回答の招待も出ます。"
        />
      ) : hits.length === 0 ? (
        <div className="flex flex-col items-start gap-2.5 px-5 py-7">
          <span className={eyebrow}>No match</span>
          <p className="font-bold text-base">
            「{trimmed}」に当てはまる出席者はいません
          </p>
          <p className="text-[13px] text-ink2">
            同伴者の名前でも探せます。回答のときの表記と違うかもしれないので、名字の一部で試してください。
          </p>
        </div>
      ) : (
        <ul className="flex flex-col px-[18px] md:rounded-xl md:bg-ticket md:px-4">
          {hits.map((hit) => (
            <li
              key={hit.item.id}
              className="border-rule border-b last:border-b-0"
            >
              <HitRow
                hit={hit}
                onClick={() =>
                  hit.blockCode ? onBlocked(hit) : onOpen(hit.item.id)
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HitRow({ hit, onClick }: { hit: SearchHit; onClick: () => void }) {
  const { item, blockCode } = hit;
  const companions = item.companions.map((c) => c.name).join(" ・ ");
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full flex-col gap-0.5 py-3 text-left md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto_88px] md:items-center md:gap-3",
        blockCode && "text-ink2",
      )}
    >
      <span className="flex items-center justify-between gap-2.5 md:contents">
        <span
          className={cn(
            "min-w-0 break-words",
            blockCode
              ? ""
              : "font-bold md:font-medium md:underline md:underline-offset-[3px]",
          )}
        >
          {blockCode
            ? (item.guestName ?? "名前未登録")
            : groupTitle(item.guestName, item.companions.length)}
        </span>
        {blockCode ? (
          <span className="flex flex-none md:hidden">
            <Badge variant={blockLabel[blockCode].variant}>
              {blockLabel[blockCode].text}
            </Badge>
          </span>
        ) : (
          <span className="flex-none font-num text-[12px] text-ink2 md:order-3 md:text-right">
            来場 {hit.arrived} / {hit.total}
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-2.5 md:contents">
        <span className="min-w-0 break-words text-[12px] text-ink2 md:order-2 md:text-[13px]">
          {!blockCode && companions && `同伴: ${companions}`}
        </span>
        <span className="flex flex-none justify-end md:order-4">
          {blockCode ? (
            <span className="flex max-md:hidden">
              <Badge variant={blockLabel[blockCode].variant}>
                {blockLabel[blockCode].text}
              </Badge>
            </span>
          ) : (
            hit.unpaid && <Badge variant="alert">未払い</Badge>
          )}
        </span>
      </span>
    </button>
  );
}
