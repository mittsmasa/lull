import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ProgramWithPerformers } from "@/lib/queries/programs";

const SLIDE_MS = 180;

type Drag = {
  id: string;
  /** 始めたときのポインタの位置と、行の上端（どちらもページの座標） */
  startPointer: number;
  startTop: number;
  pointer: number;
  before: ProgramWithPerformers[];
  latest: ProgramWithPerformers[];
  /** 入れ替えを知らせてから、画面に反映されるまで true */
  waiting: boolean;
  listeners: AbortController;
};

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 変形を含まない、一覧の中での上端。一覧ごと動いても変わらない */
const topInList = (row: HTMLElement) =>
  row.offsetTop - (row.parentElement?.offsetTop ?? 0);

function slideFrom(row: HTMLElement, offset: number) {
  if (offset === 0 || reducedMotion()) return;
  row.animate(
    [{ transform: `translateY(${offset}px)` }, { transform: "none" }],
    { duration: SLIDE_MS, easing: "ease-out" },
  );
}

/**
 * 演目の行を、つまみで引いて並べ替える。
 * 引いている行はポインタに付いて動き、ほかの行は空いた場所へ滑る。
 * 行の端が隣の行の中央を越えたら入れ替える
 */
export function useProgramReorder({
  items,
  onReorder,
  onReorderEnd,
}: {
  items: ProgramWithPerformers[];
  /** 引いている間、行が入れ替わるたびに新しい並びで呼ぶ。中断したら元の並びで呼ぶ */
  onReorder: (items: ProgramWithPerformers[]) => void;
  /** 離したときに、最後の並びで 1 回呼ぶ */
  onReorderEnd: (items: ProgramWithPerformers[]) => void;
}) {
  const rows = useRef(new Map<string, HTMLElement>());
  const previousTops = useRef(new Map<string, number>());
  const drag = useRef<Drag | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // 引いている間に張った listener から、いまの関数を呼ぶ
  const callbacks = useRef({ onReorder, onReorderEnd });
  const orderKey = items.map((item) => item.id).join(",");

  /** 引いている行をポインタの位置に置き、必要なら隣と入れ替える */
  const follow = () => {
    const current = drag.current;
    const row = current && rows.current.get(current.id);
    if (!current || !row) return;
    const top = current.startTop + current.pointer - current.startPointer;
    row.style.transform = `translateY(${top - topInList(row)}px)`;
    if (current.waiting) return;

    const index = current.latest.findIndex((item) => item.id === current.id);
    const middleOf = (at: number) => {
      const other = rows.current.get(current.latest[at]?.id ?? "");
      return other && topInList(other) + other.offsetHeight / 2;
    };
    const next = middleOf(index + 1);
    const previous = middleOf(index - 1);
    const target =
      next !== undefined && top + row.offsetHeight > next
        ? index + 1
        : previous !== undefined && top < previous
          ? index - 1
          : null;
    if (target === null) return;
    const reordered = [...current.latest];
    [reordered[index], reordered[target]] = [
      reordered[target],
      reordered[index],
    ];
    current.latest = reordered;
    current.waiting = true;
    callbacks.current.onReorder(reordered);
  };

  const finish = (result: "done" | "cancelled") => {
    const current = drag.current;
    if (!current) return;
    current.listeners.abort();
    drag.current = null;
    setDraggingId(null);
    const row = rows.current.get(current.id);
    if (row) {
      const top = current.startTop + current.pointer - current.startPointer;
      row.style.transform = "";
      slideFrom(row, top - topInList(row));
    }
    if (result === "done") callbacks.current.onReorderEnd(current.latest);
    else callbacks.current.onReorder(current.before);
  };

  useLayoutEffect(() => {
    callbacks.current = { onReorder, onReorderEnd };
  });

  // 並びが変わったら、行を前の位置から滑らせる
  useLayoutEffect(() => {
    const tops = new Map(
      [...rows.current].map(([id, row]) => [id, topInList(row)]),
    );
    for (const [id, row] of rows.current) {
      const before = previousTops.current.get(id);
      const now = tops.get(id);
      if (before === undefined || now === undefined) continue;
      if (id !== drag.current?.id) slideFrom(row, before - now);
    }
    previousTops.current = tops;
    if (drag.current) {
      drag.current.waiting = false;
      // 一度に何行も越えたときは、落ち着くまで続けて入れ替える
      follow();
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [orderKey]);

  useEffect(() => () => drag.current?.listeners.abort(), []);

  const start = (
    event: ReactPointerEvent<HTMLElement>,
    program: ProgramWithPerformers,
  ) => {
    const row = rows.current.get(program.id);
    if (!row || !event.isPrimary || event.button !== 0 || drag.current) return;
    const { pointerId } = event;
    const pointer = event.clientY + window.scrollY;
    const listeners = new AbortController();
    // 引き始めの位置を基準にするため、いまの並びでの位置を取り直す
    previousTops.current = new Map(
      [...rows.current].map(([id, el]) => [id, topInList(el)]),
    );
    drag.current = {
      id: program.id,
      startPointer: pointer,
      startTop: topInList(row),
      pointer,
      before: items,
      latest: items,
      waiting: false,
      listeners,
    };
    setDraggingId(program.id);
    // 入れ替えで行が DOM の中を移ると setPointerCapture は外れるため、window で受ける
    const options = { signal: listeners.signal };
    const on = (type: string, handle: (event: PointerEvent) => void) =>
      window.addEventListener(
        type,
        (e) => {
          if (e instanceof PointerEvent && e.pointerId === pointerId) handle(e);
        },
        options,
      );
    on("pointermove", (e) => {
      if (!drag.current) return;
      drag.current.pointer = e.clientY + window.scrollY;
      follow();
    });
    on("pointerup", () => finish("done"));
    on("pointercancel", () => finish("cancelled"));
  };

  const getRowProps = (
    program: ProgramWithPerformers,
  ): { ref: RefCallback<HTMLElement>; style: CSSProperties } => ({
    ref: (element) => {
      if (element) rows.current.set(program.id, element);
      return () => {
        rows.current.delete(program.id);
      };
    },
    style: {
      position: "relative",
      zIndex: draggingId === program.id ? 1 : undefined,
      boxShadow:
        draggingId === program.id
          ? "0 6px 18px rgba(43,34,32,0.16)"
          : undefined,
      transition: `box-shadow ${SLIDE_MS}ms ease-out`,
    },
  });

  const getHandleProps = (program: ProgramWithPerformers) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
      start(event, program),
  });

  return { getRowProps, getHandleProps };
}
