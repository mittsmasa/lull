/*
 * deferred-delete.oracle.test.ts のモデル。本番（src/）は import しない。
 * 削除する行（x・y・z）ごとに「取り消し待ち・送信中・送信済み・何もない」を持ち、
 * 法則 D1〜D5 の文から、各操作のあとの送信・隠す行・トーストを出す。
 */

export type RowId = "x" | "y" | "z";
export type Outcome = "ok" | "fail" | "reject";

export type DeleteAction =
  /** 削除を予約する。instantClose はトーストが出た直後（notify の中）に閉じる場合 */
  | { type: "schedule"; id: RowId; instantClose: boolean }
  /** 開いているトーストの「取り消す」を押す */
  | { type: "undo"; id: RowId }
  /** 開いているトーストが閉じる（時間切れ・スワイプ・閉じるボタン） */
  | { type: "close"; id: RowId }
  /** 画面を離れる */
  | { type: "flush" }
  /** flush で閉じたトーストの「閉じた」通知が、次の描画で届く */
  | { type: "tick" }
  /** 送信中の削除が決着する */
  | { type: "settle"; id: RowId; outcome: Outcome };

export type DeleteHistory = { actions: ReadonlyArray<DeleteAction> };

type RowState =
  | { kind: "none" }
  /** toast は、開いているトーストの番号（notify の中で閉じたら null） */
  | { kind: "pending"; toast: number | null }
  | { kind: "inFlight" }
  | { kind: "sent" };

export type RowKind = "none" | "pending" | "inFlight" | "sent";

export type StepExpectation = {
  /** 行ごとの状態（到達の判定に使う。観測とは比べない） */
  rows: Record<RowId, RowKind>;
  /** 隠す id（並びは問わないので x・y・z の順に持つ） */
  hidden: RowId[];
  settling: boolean;
  /** onChange に最後に渡した値。まだ一度も呼ばれていなければ null */
  lastChange: { hidden: RowId[]; settling: boolean } | null;
  /** これまでに送った id（送った順） */
  sends: RowId[];
  /** これまでに出したトーストの文言（出した順） */
  toasts: string[];
  /** これまでに閉じたトーストの番号（閉じた順） */
  dismissed: number[];
};

const IDS: ReadonlyArray<RowId> = ["x", "y", "z"];

/** 予約に渡す文言。行ごとに変え、トーストに出たかを見分けられるようにする */
export function deleteMessage(id: RowId): string {
  return `${id} を削除しました`;
}

/** 開始状態と、各操作のあとの期待値を並べる（添字 0 が開始状態） */
export function expectedDeletes(history: DeleteHistory): StepExpectation[] {
  const rows = new Map<RowId, RowState>(
    IDS.map((id) => [id, { kind: "none" }]),
  );
  const sends: RowId[] = [];
  const dismissed: number[] = [];
  const toasts: string[] = [];
  let lastChange: StepExpectation["lastChange"] = null;

  const hidden = () => IDS.filter((id) => rows.get(id)?.kind !== "none");
  const settling = () =>
    IDS.some((id) => {
      const kind = rows.get(id)?.kind;
      return kind === "pending" || kind === "inFlight";
    });
  const snapshot = () => ({ hidden: hidden(), settling: settling() });
  /** D2・D3: 隠す行か settling が変わったら、onChange は今の状態を受け取る */
  const changed = () => {
    lastChange = snapshot();
  };
  /** D1: 送るのは、トーストが閉じたときか flush のときに 1 回だけ */
  const send = (id: RowId) => {
    sends.push(id);
    rows.set(id, { kind: "inFlight" });
  };

  const steps: StepExpectation[] = [];
  const push = () =>
    steps.push({
      rows: {
        x: rows.get("x")?.kind ?? "none",
        y: rows.get("y")?.kind ?? "none",
        z: rows.get("z")?.kind ?? "none",
      },
      ...snapshot(),
      lastChange,
      sends: [...sends],
      toasts: [...toasts],
      dismissed: [...dismissed],
    });
  push();

  for (const action of history.actions) {
    switch (action.type) {
      case "schedule": {
        // D5: 取り消し待ち・送信中・送信済みの行は、予約し直しても何も変えない
        if (rows.get(action.id)?.kind !== "none") break;
        toasts.push(deleteMessage(action.id));
        if (action.instantClose) {
          send(action.id);
        } else {
          rows.set(action.id, { kind: "pending", toast: toasts.length });
        }
        changed();
        break;
      }
      case "undo": {
        // D1: 取り消したら送らない。開いているトーストが無ければ押せない
        const row = rows.get(action.id);
        if (row?.kind !== "pending" || row.toast === null) break;
        rows.set(action.id, { kind: "none" });
        changed();
        break;
      }
      case "close": {
        const row = rows.get(action.id);
        if (row?.kind !== "pending" || row.toast === null) break;
        send(action.id);
        changed();
        break;
      }
      case "flush": {
        // D1・D4: 取り消し待ちをすぐ送り、開いているトーストを閉じる
        const pending = IDS.filter((id) => rows.get(id)?.kind === "pending");
        if (pending.length === 0) break;
        for (const id of pending) {
          const row = rows.get(id);
          send(id);
          if (row?.kind === "pending" && row.toast !== null)
            dismissed.push(row.toast);
        }
        changed();
        break;
      }
      case "tick":
        // flush で閉じたトーストの「閉じた」は、その行がもう取り消し待ちでないので何も変えない
        break;
      case "settle": {
        if (rows.get(action.id)?.kind !== "inFlight") break;
        // D2: 成功した行は隠し続け、失敗した行は戻す
        rows.set(action.id, {
          kind: action.outcome === "ok" ? "sent" : "none",
        });
        changed();
        break;
      }
    }
    push();
  }
  return steps;
}
