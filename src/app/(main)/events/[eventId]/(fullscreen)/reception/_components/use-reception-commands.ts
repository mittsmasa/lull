"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type {
  CheckInSummary,
  ReceptionRosterItem,
} from "@/lib/queries/invitations";
import {
  alreadyCheckedInMessage,
  applyCheckIn,
  bulkCheckInKey,
  type CheckInPerson,
  type CheckInTarget,
  checkedInMessage,
  type DeviceCheckIn,
  extractInvitationToken,
  failScanGate,
  type GroupNotice,
  networkErrorCopy,
  passScanGate,
  type ReceptionErrorCode,
  receptionErrorCopy,
  type ScanGate,
  type ScannedGuest,
  selectDeviceCheckIns,
  upsertRosterItem,
} from "@/lib/reception";
import type { LookupInvitation, LookupPayment } from "../_actions";
import type { ReceptionActions } from "./reception-actions";
import { vibrate } from "./vibrate";

/** カメラの上に重ねる照会エラー。network は照会が action に届かなかった */
export type ScanError =
  | { code: ReceptionErrorCode; who?: ScannedGuest }
  | { code: "network" };

/** 時刻と識別子の出どころ（Storybook・テストで固定する） */
export type ReceptionClock = {
  now: () => number;
  newId: () => string;
};

export const systemClock: ReceptionClock = {
  now: () => Date.now(),
  newId: () => crypto.randomUUID(),
};

/** QR を読んで開く招待 */
export type ScannedGroup = {
  invitationId: string;
  notice: GroupNotice | null;
};

const UNDO_PREFIX = "undo:";

/**
 * 受付の操作（照会・来場の記録・取り消し）と、その結果を映す一覧。
 * 一覧（roster）を画面の正にし、この端末の記録は一覧と突き合わせて出す。
 * サーバーから新しい props が届いたら（最新にする・action の再検証）一覧を置き換える。
 * 画面の移り変わり（どの招待を開くか）は持たず、照会の結果として返す。
 */
export function useReceptionCommands({
  actions,
  serverRoster,
  serverSummary,
  clock = systemClock,
  initialCheckIns = [],
  initialScanError = null,
}: {
  actions: ReceptionActions;
  serverRoster: ReceptionRosterItem[];
  serverSummary: CheckInSummary;
  clock?: ReceptionClock;
  /** Storybook で状態を作るための初期値 */
  initialCheckIns?: DeviceCheckIn[];
  initialScanError?: ScanError | null;
}) {
  // サーバーの props が変わったら置き換える（最新にする・再検証のあと）
  const [roster, setRoster] = useState(serverRoster);
  const [summary, setSummary] = useState(serverSummary);
  const [prevServer, setPrevServer] = useState({ serverRoster, serverSummary });
  if (
    prevServer.serverRoster !== serverRoster ||
    prevServer.serverSummary !== serverSummary
  ) {
    setPrevServer({ serverRoster, serverSummary });
    setRoster(serverRoster);
    setSummary(serverSummary);
  }
  // トーストの「取り消す」は押された時点の一覧で突き合わせる
  const rosterRef = useRef(roster);
  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  const [rawCheckIns, setRawCheckIns] =
    useState<DeviceCheckIn[]>(initialCheckIns);
  const checkIns = useMemo(
    () => selectDeviceCheckIns(rawCheckIns, roster),
    [rawCheckIns, roster],
  );
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [scanError, setScanError] = useState<ScanError | null>(
    initialScanError,
  );
  const [looking, setLooking] = useState(false);
  const gateRef = useRef<ScanGate>(null);

  const withPending = async (key: string, run: () => Promise<void>) => {
    setPendingKeys((prev) => new Set(prev).add(key));
    try {
      await run();
    } finally {
      setPendingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const showActionError = (code: ReceptionErrorCode) => {
    const copy = receptionErrorCopy[code];
    toast.error(copy.title, { description: copy.hint });
  };
  const showNetworkError = (op: "checkIn" | "undo") => {
    const copy = networkErrorCopy[op];
    toast.error(copy.title, { description: copy.hint });
  };

  // ---------- 取り消し ----------
  /** 1 人ずつ取り消す。途中で失敗したら止め、取り消せた人だけ一覧へ反映する */
  const undoTargets = async (
    invitationId: string,
    targets: CheckInTarget[],
  ) => {
    for (const t of targets) {
      const outcome = await actions.undoCheckIn(
        invitationId,
        t.type,
        t.type === "companion" ? t.id : undefined,
      );
      if (!outcome.sent) {
        showNetworkError("undo");
        return;
      }
      const { result } = outcome;
      if (!result.ok) {
        showActionError(result.code);
        return;
      }
      setSummary(result.summary);
      setRoster((prev) => applyCheckIn(prev, invitationId, [t], false, null));
    }
    toast("来場の記録を取り消しました", { position: "top-center" });
  };

  /** この端末の記録を取り消す。押した時点でまだその記録のとおり来場済みの人だけを取り消す */
  const undoDeviceCheckIn = (checkIn: DeviceCheckIn) =>
    withPending(`${UNDO_PREFIX}${checkIn.id}`, async () => {
      const [current] = selectDeviceCheckIns([checkIn], rosterRef.current);
      if (!current) {
        toast("この記録はすでに取り消されています", {
          position: "top-center",
        });
        return;
      }
      await undoTargets(
        current.invitationId,
        current.persons.map((p) => p.target),
      );
    });

  const undoCheckIn = (invitationId: string, person: CheckInPerson) =>
    withPending(person.key, () => undoTargets(invitationId, [person.target]));

  // ---------- 来場の記録 ----------
  const afterCheckedIn = (
    invitationId: string,
    persons: { target: CheckInTarget; name: string }[],
    at: number,
  ) => {
    const checkIn: DeviceCheckIn = {
      id: clock.newId(),
      invitationId,
      at,
      persons,
    };
    setRawCheckIns((prev) => [checkIn, ...prev].slice(0, 20));
    vibrate(10);
    toast.success(checkedInMessage(persons.map((p) => p.name)), {
      position: "top-center",
      duration: 6000,
      action: {
        label: "取り消す",
        onClick: () => void undoDeviceCheckIn(checkIn),
      },
    });
  };

  const checkIn = (invitationId: string, person: CheckInPerson) =>
    withPending(person.key, async () => {
      const { target, name } = person;
      const outcome = await actions.checkIn(
        invitationId,
        target.type,
        target.type === "companion" ? target.id : undefined,
      );
      if (!outcome.sent) {
        showNetworkError("checkIn");
        return;
      }
      const { result } = outcome;
      if (!result.ok) {
        showActionError(result.code);
        return;
      }
      setSummary(result.summary);
      setRoster((prev) =>
        applyCheckIn(prev, invitationId, [target], true, result.checkedInAt),
      );
      if (!result.updated) {
        // ほかの端末が先に記録していた。この端末の記録にはしない（取り消しも出さない）
        toast(alreadyCheckedInMessage(name, result.checkedInAt), {
          position: "top-center",
        });
        return;
      }
      afterCheckedIn(invitationId, [{ target, name }], result.checkedInAt);
    });

  const bulkCheckIn = (item: ReceptionRosterItem) =>
    withPending(bulkCheckInKey(item.id), async () => {
      const outcome = await actions.bulkCheckIn(item.id);
      if (!outcome.sent) {
        showNetworkError("checkIn");
        return;
      }
      const { result } = outcome;
      if (!result.ok) {
        showActionError(result.code);
        return;
      }
      setSummary(result.summary);
      const persons: { target: CheckInTarget; name: string }[] = [];
      if (result.guest.updated) {
        persons.push({
          target: { type: "guest" },
          name: item.guestName ?? "名前未登録",
        });
      }
      for (const c of result.companions) {
        if (!c.updated) continue;
        persons.push({
          target: { type: "companion", id: c.id },
          name: item.companions.find((x) => x.id === c.id)?.name ?? "",
        });
      }
      if (persons.length === 0) {
        toast("すでに全員来場済みです", { position: "top-center" });
        return;
      }
      const at = result.checkedInAt;
      setRoster((prev) =>
        applyCheckIn(
          prev,
          item.id,
          persons.map((p) => p.target),
          true,
          at,
        ),
      );
      afterCheckedIn(item.id, persons, at);
    });

  // ---------- QR の照会（止めずに読み続ける） ----------
  /** 読んだ文字列を照会する。開く招待を返し、開けないときはエラーを出して null */
  const lookupScanned = async (text: string): Promise<ScannedGroup | null> => {
    const pass = passScanGate(gateRef.current, text, clock.now());
    gateRef.current = pass.gate;
    if (pass.ignore) return null;
    const token = extractInvitationToken(text);
    if (!token) {
      setScanError({ code: "invalid_qr" });
      return null;
    }
    setLooking(true);
    try {
      const outcome = await actions.lookup(token);
      if (!outcome.sent) {
        // 通信が戻れば同じ QR を見せたまま照会し直せるよう、少し待ってから読み直す
        // （すぐ読み直すと、切れている間は毎フレーム照会が飛ぶ）
        gateRef.current = failScanGate(text, clock.now());
        setScanError({ code: "network" });
        return null;
      }
      const { result } = outcome;
      if (!result.ok) {
        setScanError(
          result.who
            ? { code: result.code, who: result.who }
            : { code: result.code },
        );
        return null;
      }
      setScanError(null);
      vibrate(10);
      setRoster((prev) =>
        upsertRosterItem(prev, rosterItemFromLookup(result.invitation)),
      );
      return {
        invitationId: result.invitation.id,
        notice:
          result.code === "already_checked_in"
            ? {
                kind: "already",
                name: result.invitation.guestName ?? "",
                at: result.checkedInAt,
              }
            : null,
      };
    } finally {
      setLooking(false);
    }
  };

  /** 受領・入金確認の結果を一覧へ返す（ポーリングの effect が依存するので安定させる） */
  const updatePayment = useCallback(
    (invitationId: string, payment: LookupPayment) =>
      setRoster((prev) =>
        prev.map((r) =>
          r.id === invitationId
            ? {
                ...r,
                paymentMethod: payment.paymentMethod,
                paidAmount: payment.paidAmount,
                receipts: payment.receipts,
              }
            : r,
        ),
      ),
    [],
  );

  return {
    roster,
    summary,
    /** この端末で記録した来場（新しい順。一覧と突き合わせ済み） */
    checkIns,
    /** 送信中のキー（checkInKey / bulkCheckInKey / 端末の記録の取り消し） */
    pendingKeys,
    /** この端末の記録を取り消している最中か */
    undoingDeviceCheckIn: [...pendingKeys].some((k) =>
      k.startsWith(UNDO_PREFIX),
    ),
    scanError,
    looking,
    clearScanError: () => setScanError(null),
    /** 読み取りをやり直す。エラーを消し、直前に読んだ QR も読み直せるようにする */
    restartScan: () => {
      gateRef.current = null;
      setScanError(null);
    },
    lookupScanned,
    checkIn,
    bulkCheckIn,
    undoCheckIn,
    undoDeviceCheckIn,
    updatePayment,
  };
}

/** 照会の結果を一覧の形にそろえる（QR 経由と名前検索経由で同じ画面にする） */
function rosterItemFromLookup(inv: LookupInvitation): ReceptionRosterItem {
  return {
    id: inv.id,
    guestName: inv.guestName,
    inviterDisplayName: inv.inviterDisplayName,
    status: "accepted",
    invalidated: false,
    checkedIn: inv.checkedIn,
    checkedInAt: inv.checkedInAt,
    afterPartyAttendance: inv.afterPartyAttendance,
    paymentMethod: inv.payment.paymentMethod,
    paidAmount: inv.payment.paidAmount,
    receipts: inv.payment.receipts,
    companions: inv.companions,
  };
}
