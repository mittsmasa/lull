"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { surfaceStyle } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Badge } from "@/components/ui/badge";
import { PROGRAM_TYPE_LABELS } from "@/db/schema";
import type { ActionOutcome } from "@/lib/call-action";
import { selectProgramHeadline } from "@/lib/program-view";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { useProgramReorder } from "./use-program-reorder";

/** 行の列。モバイルは つまみ・時刻・本文、PC は つまみ・時刻・所要・種別・曲目・出演 */
const rowGrid = (draggable: boolean) =>
  css.raw(
    { display: "grid", alignItems: "baseline", gapX: "2" },
    draggable
      ? {
          gridTemplateColumns: {
            base: "22px 52px minmax(0, 1fr)",
            md: "22px 60px 64px 76px minmax(0, 1fr) minmax(0, 200px)",
          },
        }
      : {
          gridTemplateColumns: {
            base: "52px minmax(0, 1fr)",
            md: "60px 64px 76px minmax(0, 1fr) minmax(0, 200px)",
          },
        },
  );

// ============================================================
// 一覧
// ============================================================

export function ProgramList({
  programs,
  allPrograms,
  draggable,
  canModify,
  selectedId,
  onOpen,
  onReorder,
}: {
  /** 表示する行（絞り込み後） */
  programs: ProgramWithPerformers[];
  /** 並べ替えの保存に使う全行 */
  allPrograms: ProgramWithPerformers[];
  draggable: boolean;
  canModify: boolean;
  selectedId: string | null;
  onOpen: (id: string) => void;
  /** 並びを保存する（全行の id を当日の順で） */
  onReorder: (
    ids: string[],
  ) => Promise<ActionOutcome<{ error: string } | null>>;
}) {
  const serverKey = programs.map((p) => p.id).join(",");
  const [orderIds, setOrderIds] = useState(() => programs.map((p) => p.id));
  const [sourceKey, setSourceKey] = useState(serverKey);
  /** 最後に保存した（またはサーバーから来た）並び */
  const savedRef = useRef(serverKey);
  // サーバーから違う並び（追加・削除・ほかの人の並べ替え）が来たら取り直す
  if (sourceKey !== serverKey) {
    setSourceKey(serverKey);
    setOrderIds(programs.map((p) => p.id));
    savedRef.current = serverKey;
  }
  const byId = new Map(programs.map((p) => [p.id, p]));
  const order = orderIds
    .map((id) => byId.get(id))
    .filter((p): p is ProgramWithPerformers => p !== undefined);
  const setOrder = (next: ProgramWithPerformers[]) =>
    setOrderIds(next.map((p) => p.id));

  const save = (next: ProgramWithPerformers[]) => {
    const ids = next.map((p) => p.id);
    if (ids.join(",") === savedRef.current) return;
    // 絞り込み中は並べ替えないので、表示中の行 = 全行
    if (ids.length !== allPrograms.length) return;
    const previous = savedRef.current;
    savedRef.current = ids.join(",");
    const restore = (message: string) => {
      savedRef.current = previous;
      setOrder(programs);
      toast.error(message);
    };
    void onReorder(ids).then((outcome) => {
      if (!outcome.sent) {
        restore(
          "並びを保存できませんでした。通信を確かめて、もう一度並べ替えてください。",
        );
      } else if (outcome.result?.error) {
        restore(`並びを保存できませんでした。${outcome.result.error}`);
      } else {
        toast.success("並びを保存しました", {
          id: "program-reorder",
          duration: 1500,
        });
      }
    });
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
    save(next);
  };

  const rows = draggable ? order : programs;
  const { getRowProps, getHandleProps } = useProgramReorder({
    items: rows,
    onReorder: setOrder,
    onReorderEnd: save,
  });

  return (
    <div
      className={css(surfaceStyle, {
        px: "3.5",
        py: "1",
        bg: { md: "transparent" },
        p: { md: "0" },
        fontSize: { md: "13px" },
      })}
    >
      <div
        aria-hidden="true"
        className={css(rowGrid(draggable), {
          display: { base: "none", md: "grid" },
          borderColor: "line",
          borderBottomWidth: "1.5px",
          px: "2",
          py: "2",
          fontWeight: "bold",
          color: "ink2",
          fontSize: "xs",
        })}
      >
        {draggable && <span />}
        <span>時刻</span>
        <span className={css({ textAlign: "right" })}>所要</span>
        <span>種別</span>
        <span>曲目・タイトル</span>
        <span>出演</span>
      </div>
      <ol aria-label="プログラム（当日の順）">
        {rows.map((program, index) => (
          <ProgramRow
            key={program.id}
            program={program}
            draggable={draggable}
            canModify={canModify}
            selected={selectedId === program.id}
            onOpen={onOpen}
            rowProps={getRowProps(program)}
            handleProps={getHandleProps(program)}
            onMove={(delta) => move(index, delta)}
          />
        ))}
      </ol>
    </div>
  );
}

function ProgramRow({
  program,
  draggable,
  canModify,
  selected,
  onOpen,
  rowProps,
  handleProps,
  onMove,
}: {
  program: ProgramWithPerformers;
  draggable: boolean;
  canModify: boolean;
  selected: boolean;
  onOpen: (id: string) => void;
  rowProps: ReturnType<ReturnType<typeof useProgramReorder>["getRowProps"]>;
  handleProps: ReturnType<
    ReturnType<typeof useProgramReorder>["getHandleProps"]
  >;
  onMove: (delta: -1 | 1) => void;
}) {
  const { title, moreCount } = selectProgramHeadline(program);
  const isPerformance = program.type === "performance";
  const names = program.performers.map((p) => p.displayName).join("・");
  const duration =
    program.estimatedDuration === null
      ? null
      : `${program.estimatedDuration} 分`;
  const mobileSub = [
    isPerformance ? names : null,
    duration ?? (isPerformance ? "所要未定" : null),
  ]
    .filter(Boolean)
    .join(" ・ ");

  const cells = (
    <>
      <span>
        {program.scheduledTime ? (
          <span
            className={css({
              textStyle: "num",
              fontSize: { base: "xs", md: "13px" },
            })}
          >
            {program.scheduledTime}
          </span>
        ) : (
          <Badge variant="wait">未定</Badge>
        )}
      </span>
      <span
        className={css({
          display: { base: "none", md: "block" },
          textAlign: "right",
          textStyle: "num",
        })}
      >
        {duration ?? <Badge variant="wait">未定</Badge>}
      </span>
      <span className={css({ display: { base: "none", md: "block" } })}>
        <Badge variant={isPerformance ? "yes" : "no"}>
          {PROGRAM_TYPE_LABELS[program.type]}
        </Badge>
      </span>
      <span className={css({ minW: "0", overflowWrap: "anywhere" })}>
        {/* モバイル: 見出し + 小さな 1 行 */}
        <span className={css({ display: { md: "none" } })}>
          {program.type === "intermission" ? (
            <span className={css({ fontSize: "13px", color: "ink2" })}>
              {[title || "休憩", duration].filter(Boolean).join(" ・ ")}
            </span>
          ) : (
            <>
              <span className={css(isPerformance && { fontWeight: "bold" })}>
                {title}
              </span>
              {moreCount > 0 && (
                <span className={css({ fontSize: "13px" })}>
                  {" "}
                  ほか {moreCount} 曲
                </span>
              )}
              {mobileSub && (
                <span
                  className={css({
                    display: "block",
                    color: "ink2",
                    fontSize: "xs",
                  })}
                >
                  {mobileSub}
                </span>
              )}
            </>
          )}
        </span>
        {/* PC: 曲ごとに 1 行（作曲者つき） */}
        <span className={css({ display: { base: "none", md: "block" } })}>
          {isPerformance ? (
            program.pieces.map((piece) => (
              <span key={piece.id} className={css({ display: "block" })}>
                {piece.title}
                {piece.composer && (
                  <span className={css({ color: "ink2", fontSize: "xs" })}>
                    {" "}
                    / {piece.composer}
                  </span>
                )}
              </span>
            ))
          ) : (
            <span
              className={css(
                program.type === "intermission" && { color: "ink2" },
              )}
            >
              {title}
            </span>
          )}
        </span>
      </span>
      <span
        className={css({
          display: { base: "none", md: "block" },
          color: "ink2",
          overflowWrap: "anywhere",
        })}
      >
        {names}
      </span>
    </>
  );

  const rowStyle = css.raw(
    {
      borderColor: "rule",
      borderBottomWidth: "1px",
      bg: { base: "ticket", md: "transparent" },
      _last: { borderBottomWidth: { base: "0", md: "1px" } },
    },
    selected && { bg: { base: "wineTint", md: "wineTint" } },
  );

  return (
    <li {...rowProps} className={css(rowStyle)}>
      <div className={css(rowGrid(draggable), { py: "11px", px: { md: "2" } })}>
        {draggable && (
          <button
            type="button"
            aria-label={`「${title}」を並べ替える（上下の矢印キーで移動）`}
            className={css({
              cursor: "grab",
              touchAction: "none",
              alignSelf: "center",
              color: "line",
              letterSpacing: "-2px",
              _active: { cursor: "grabbing" },
            })}
            {...handleProps}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                onMove(-1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                onMove(1);
              }
            }}
          >
            ⋮⋮
          </button>
        )}
        {canModify ? (
          <button
            type="button"
            onClick={() => onOpen(program.id)}
            className={css({
              gridColumn: { base: "span 2 / span 2", md: "span 5 / span 5" },
              display: "grid",
              gridTemplateColumns: "subgrid",
              alignItems: "baseline",
              textAlign: "left",
              outline: "none",
              _focusVisible: { ring: "outside" },
            })}
          >
            {cells}
          </button>
        ) : (
          <div
            className={css({
              gridColumn: { base: "span 2 / span 2", md: "span 5 / span 5" },
              display: "grid",
              gridTemplateColumns: "subgrid",
              alignItems: "baseline",
            })}
          >
            {cells}
          </div>
        )}
      </div>
    </li>
  );
}
