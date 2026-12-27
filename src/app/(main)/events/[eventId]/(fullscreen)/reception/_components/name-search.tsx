import { EmptyState } from "@/components/lull/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  groupTitle,
  receptionErrorCopy,
  type SearchHit,
} from "@/lib/reception";
import { css } from "@/styled-system/css";
import { eyebrow, linkStyle, ScanAlert } from "./reception-parts";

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
    <div
      className={css({
        display: "flex",
        flex: "1",
        flexDirection: "column",
        gap: { md: "3.5" },
      })}
    >
      <div
        className={css({
          display: "flex",
          minH: "14",
          alignItems: "center",
          gap: "2.5",
          px: "18px",
          py: "3.5",
          p: { md: "0" },
        })}
      >
        <div className={css({ display: "flex", minW: "0", flex: "1" })}>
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
          className={css(linkStyle, { display: { md: "none" } })}
        >
          キャンセル
        </button>
        <div className={css({ display: { base: "flex", mdDown: "none" } })}>
          <Button variant="outline" onClick={onCancel}>
            カメラに戻る
          </Button>
        </div>
      </div>

      {blocked?.blockCode && (
        <div className={css({ px: "18px", pb: "2", p: { md: "0" } })}>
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
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "2.5",
            px: "5",
            py: "7",
          })}
        >
          <span className={css(eyebrow)}>No match</span>
          <p className={css({ fontWeight: "bold", fontSize: "base" })}>
            「{trimmed}」に当てはまる出席者はいません
          </p>
          <p className={css({ fontSize: "13px", color: "ink2" })}>
            同伴者の名前でも探せます。回答のときの表記と違うかもしれないので、名字の一部で試してください。
          </p>
        </div>
      ) : (
        <ul
          className={css({
            display: "flex",
            flexDirection: "column",
            px: { base: "18px", md: "4" },
            borderRadius: { md: "xl" },
            bg: { md: "ticket" },
          })}
        >
          {hits.map((hit) => (
            <li
              key={hit.item.id}
              className={css({
                borderColor: "rule",
                borderBottomWidth: "1px",
                _last: { borderBottomWidth: "0" },
              })}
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
      className={css(
        {
          display: { base: "flex", md: "grid" },
          w: "full",
          flexDirection: "column",
          gap: { base: "0.5", md: "3" },
          py: "3",
          textAlign: "left",
          gridTemplateColumns: {
            md: "minmax(0, 1.2fr) minmax(0, 1fr) auto 88px",
          },
          alignItems: { md: "center" },
        },
        blockCode && { color: "ink2" },
      )}
    >
      <span
        className={css({
          display: { base: "flex", md: "contents" },
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2.5",
        })}
      >
        <span
          className={css(
            { minW: "0", overflowWrap: "break-word" },
            blockCode
              ? undefined
              : {
                  fontWeight: { base: "bold", md: "medium" },
                  textDecorationLine: { md: "underline" },
                  textUnderlineOffset: { md: "3px" },
                },
          )}
        >
          {blockCode
            ? (item.guestName ?? "名前未登録")
            : groupTitle(item.guestName, item.companions.length)}
        </span>
        {blockCode ? (
          <span
            className={css({
              display: { base: "flex", md: "none" },
              flex: "none",
            })}
          >
            <Badge variant={blockLabel[blockCode].variant}>
              {blockLabel[blockCode].text}
            </Badge>
          </span>
        ) : (
          <span
            className={css({
              flex: "none",
              textStyle: "num",
              fontSize: "12px",
              color: "ink2",
              order: { md: "3" },
              textAlign: { md: "right" },
            })}
          >
            来場 {hit.arrived} / {hit.total}
          </span>
        )}
      </span>
      <span
        className={css({
          display: { base: "flex", md: "contents" },
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2.5",
        })}
      >
        <span
          className={css({
            minW: "0",
            overflowWrap: "break-word",
            fontSize: { base: "12px", md: "13px" },
            color: "ink2",
            order: { md: "2" },
          })}
        >
          {!blockCode && companions && `同伴: ${companions}`}
        </span>
        <span
          className={css({
            display: "flex",
            flex: "none",
            justifyContent: "flex-end",
            order: { md: "4" },
          })}
        >
          {blockCode ? (
            <span
              className={css({ display: { base: "flex", mdDown: "none" } })}
            >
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
