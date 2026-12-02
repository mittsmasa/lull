import type { ProgramType } from "@/db/schema";

/** 一覧と所要の合計に要る、演目 1 件分の値 */
export type ProgramSummaryInput = {
  type: ProgramType;
  scheduledTime: string | null;
  estimatedDuration: number | null;
};

export type ProgramDurationSummary = {
  /** 所要が入っている演目の合計（分） */
  totalMinutes: number;
  /** 所要が未定の演目の数（合計から除いた数） */
  untimedDurationCount: number;
  /** 予定時刻が未定の演目の数 */
  unscheduledCount: number;
};

/**
 * M6 の「所要の合計 約 43 分（未定 1 件を除く）」の材料。
 * 所要が未定の演目は合計に入れず、数だけ返す
 */
export function summarizeProgramDuration(
  programs: ProgramSummaryInput[],
): ProgramDurationSummary {
  let totalMinutes = 0;
  let untimedDurationCount = 0;
  let unscheduledCount = 0;
  for (const program of programs) {
    if (program.estimatedDuration === null) untimedDurationCount += 1;
    else totalMinutes += program.estimatedDuration;
    if (program.scheduledTime === null) unscheduledCount += 1;
  }
  return { totalMinutes, untimedDurationCount, unscheduledCount };
}

/** 合計の一文。演目が無ければ null */
export function formatDurationSummary(
  summary: ProgramDurationSummary,
  programCount: number,
): string | null {
  if (programCount === 0) return null;
  if (summary.untimedDurationCount === programCount) {
    return "所要はまだ入っていません";
  }
  const base = `所要の合計 約 ${summary.totalMinutes} 分`;
  return summary.untimedDurationCount > 0
    ? `${base}（未定 ${summary.untimedDurationCount} 件を除く）`
    : base;
}

/**
 * 一覧の見出し。演奏は「最初の曲 ほか n 曲」、それ以外はタイトル 1 つ
 * （演奏以外も pieces に 1 件持つ）
 */
export function selectProgramHeadline(program: {
  type: ProgramType;
  pieces: { title: string }[];
}): { title: string; moreCount: number } {
  const first = program.pieces[0]?.title ?? "";
  if (program.type !== "performance") return { title: first, moreCount: 0 };
  return { title: first, moreCount: Math.max(0, program.pieces.length - 1) };
}

/** 並べ替え（つまみ）を出せるか。出せないときは、見える理由があれば返す */
export type ReorderAvailability =
  | { enabled: true }
  | { enabled: false; reason: string | null };

/**
 * 並べ替えは全行の並びを保存するため、全行が見えていて確定しているときだけ許す。
 * - 終了後・行が 1 件以下: 理由は出さない（並べ替えるものがない）
 * - 出演者で絞り込み中: 絞り込みの印が理由を示す
 * - 削除の取り消し待ち・送信中: 取り消すと行が戻り、保存した並びと番号が重なるため止める
 */
export function selectReorderAvailability({
  canModify,
  filtered,
  rowCount,
  deleteSettling,
}: {
  canModify: boolean;
  filtered: boolean;
  rowCount: number;
  deleteSettling: boolean;
}): ReorderAvailability {
  if (!canModify || filtered || rowCount < 2) {
    return { enabled: false, reason: null };
  }
  if (deleteSettling) {
    return {
      enabled: false,
      reason: "削除を取り消せる間は並べ替えできません。",
    };
  }
  return { enabled: true };
}
