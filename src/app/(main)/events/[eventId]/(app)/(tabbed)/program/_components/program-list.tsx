"use client";

import { Reorder, useDragControls } from "motion/react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { surfaceClass } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Badge } from "@/components/ui/badge";
import { PROGRAM_TYPE_LABELS } from "@/db/schema";
import { selectProgramHeadline } from "@/lib/program-view";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { cn } from "@/lib/utils";

/** 行の列。モバイルは つまみ・時刻・本文、PC は つまみ・時刻・所要・種別・曲目・出演 */
const rowGrid = (draggable: boolean) =>
  cn(
    "grid items-baseline gap-x-2",
    draggable
      ? "grid-cols-[22px_52px_minmax(0,1fr)] md:grid-cols-[22px_60px_64px_76px_minmax(0,1fr)_minmax(0,200px)]"
      : "grid-cols-[52px_minmax(0,1fr)] md:grid-cols-[60px_64px_76px_minmax(0,1fr)_minmax(0,200px)]",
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
  onReorder: (ids: string[]) => Promise<{ error: string } | null>;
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
    void onReorder(ids).then(
      (result) => {
        if (result?.error) {
          restore(`並びを保存できませんでした。${result.error}`);
        } else {
          toast.success("並びを保存しました", {
            id: "program-reorder",
            duration: 1500,
          });
        }
      },
      (error: unknown) => {
        // redirect / notFound はそのまま Next.js に渡す
        unstable_rethrow(error);
        restore(
          "並びを保存できませんでした。通信を確かめて、もう一度並べ替えてください。",
        );
      },
    );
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

  return (
    <div
      className={cn(
        surfaceClass,
        "px-3.5 py-1 md:bg-transparent md:p-0 md:text-[13px]",
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          rowGrid(draggable),
          "hidden border-line border-b-[1.5px] px-2 py-2 font-bold text-ink2 text-xs md:grid",
        )}
      >
        {draggable && <span />}
        <span>時刻</span>
        <span className="text-right">所要</span>
        <span>種別</span>
        <span>曲目・タイトル</span>
        <span>出演</span>
      </div>
      <Reorder.Group
        as="ol"
        axis="y"
        values={rows}
        onReorder={setOrder}
        aria-label="プログラム（当日の順）"
      >
        {rows.map((program, index) => (
          <ProgramRow
            key={program.id}
            program={program}
            draggable={draggable}
            canModify={canModify}
            selected={selectedId === program.id}
            onOpen={onOpen}
            onDragEnd={() => save(order)}
            onMove={(delta) => move(index, delta)}
          />
        ))}
      </Reorder.Group>
    </div>
  );
}

function ProgramRow({
  program,
  draggable,
  canModify,
  selected,
  onOpen,
  onDragEnd,
  onMove,
}: {
  program: ProgramWithPerformers;
  draggable: boolean;
  canModify: boolean;
  selected: boolean;
  onOpen: (id: string) => void;
  onDragEnd: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const controls = useDragControls();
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
          <span className="font-num text-xs md:text-[13px]">
            {program.scheduledTime}
          </span>
        ) : (
          <Badge variant="wait">未定</Badge>
        )}
      </span>
      <span className="hidden text-right font-num md:block">
        {duration ?? <Badge variant="wait">未定</Badge>}
      </span>
      <span className="hidden md:block">
        <Badge variant={isPerformance ? "yes" : "no"}>
          {PROGRAM_TYPE_LABELS[program.type]}
        </Badge>
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {/* モバイル: 見出し + 小さな 1 行 */}
        <span className="md:hidden">
          {program.type === "intermission" ? (
            <span className="text-[13px] text-ink2">
              {[title || "休憩", duration].filter(Boolean).join(" ・ ")}
            </span>
          ) : (
            <>
              <span className={cn(isPerformance && "font-bold")}>{title}</span>
              {moreCount > 0 && (
                <span className="text-[13px]"> ほか {moreCount} 曲</span>
              )}
              {mobileSub && (
                <span className="block text-ink2 text-xs">{mobileSub}</span>
              )}
            </>
          )}
        </span>
        {/* PC: 曲ごとに 1 行（作曲者つき） */}
        <span className="hidden md:block">
          {isPerformance ? (
            program.pieces.map((piece) => (
              <span key={piece.id} className="block">
                {piece.title}
                {piece.composer && (
                  <span className="text-ink2 text-xs"> / {piece.composer}</span>
                )}
              </span>
            ))
          ) : (
            <span
              className={cn(program.type === "intermission" && "text-ink2")}
            >
              {title}
            </span>
          )}
        </span>
      </span>
      <span className="hidden text-ink2 md:block [overflow-wrap:anywhere]">
        {names}
      </span>
    </>
  );

  const rowClass = cn(
    "border-rule border-b bg-ticket last:border-b-0 md:bg-transparent md:last:border-b",
    selected && "bg-wine-tint md:bg-wine-tint",
  );

  return (
    <Reorder.Item
      as="li"
      value={program}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      // 既定の tabIndex（Space + 矢印での並べ替え）は使わず、つまみのキー操作で並べ替える
      tabIndex={-1}
      transition={{ duration: 0.18, ease: "easeOut" }}
      whileDrag={{ boxShadow: "0 6px 18px rgba(43,34,32,0.16)" }}
      className={rowClass}
    >
      <div className={cn(rowGrid(draggable), "py-[11px] md:px-2")}>
        {draggable && (
          <button
            type="button"
            aria-label={`「${title}」を並べ替える（上下の矢印キーで移動）`}
            className="cursor-grab touch-none self-center text-line tracking-[-2px] active:cursor-grabbing"
            onPointerDown={(e) => controls.start(e)}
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
            className={cn(
              "col-span-2 grid grid-cols-subgrid items-baseline text-left outline-none focus-visible:ring-2 focus-visible:ring-ring md:col-span-5",
            )}
          >
            {cells}
          </button>
        ) : (
          <div className="col-span-2 grid grid-cols-subgrid items-baseline md:col-span-5">
            {cells}
          </div>
        )}
      </div>
    </Reorder.Item>
  );
}
