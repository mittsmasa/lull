"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EventStatus } from "@/db/schema";
import { canReceivePayment } from "@/lib/event-status";
import { formatEpochTime } from "@/lib/format";
import type { FeeSettings } from "@/lib/payment";
import type {
  CheckInSummary,
  ReceptionRosterItem,
} from "@/lib/queries/invitations";
import {
  type Attendee,
  applyCheckIn,
  buildGroup,
  type CameraErrorKind,
  type CheckInTarget,
  cameraErrorCopy,
  type DeviceRecord,
  extractInvitationToken,
  filterAttendees,
  flattenAttendees,
  type GroupNotice,
  type GroupPerson,
  initialUi,
  isCameraActive,
  mobileView,
  passScanGate,
  type ReceptionErrorCode,
  type ReceptionUi,
  receptionErrorCopy,
  receptionMode,
  recordedMessage,
  recordLabel,
  reduceUi,
  type ScanGate,
  type SearchHit,
  searchRoster,
  type UiAction,
  upsertRosterItem,
} from "@/lib/reception";
import { cn } from "@/lib/utils";
import type { LookupInvitation, LookupPayment } from "../_actions";
import { FollowupList } from "./followup-list";
import { GroupTicket } from "./group-ticket";
import { NameSearch } from "./name-search";
import { PayQrPanel } from "./pay-qr-panel";
import { PaymentSection } from "./payment-section";
import type { ReceptionActions } from "./reception-actions";
import {
  ArrivalCount,
  BottomActions,
  CameraArea,
  DeviceRecords,
  eyebrow,
  LastRecord,
  linkClass,
  MobileTop,
  ScanAlert,
  ScanBusy,
  TopButton,
  TopLink,
} from "./reception-parts";
import { type PayQrState, usePaymentFlow } from "./use-payment-flow";
import { vibrate } from "./vibrate";

export type ReceptionEvent = FeeSettings & {
  id: string;
  name: string;
  status: EventStatus;
};

/** カメラの上に重ねる照会エラー */
export type ScanError = {
  code: ReceptionErrorCode;
  guestName?: string | null;
  inviterDisplayName?: string;
};

type CameraRenderer = (props: {
  onScan: (text: string) => void;
  onError: (kind: CameraErrorKind) => void;
}) => React.ReactNode;

export type ReceptionScreenProps = {
  event: ReceptionEvent;
  summary: CheckInSummary;
  roster: ReceptionRosterItem[];
  stripeEnabled: boolean;
  /** 一覧を取った時刻（「18:51 時点」） */
  fetchedAt: number;
  actions: ReceptionActions;
  /** カメラの映像。本番は QrScanner、Storybook では渡さない（暗い面だけ出す） */
  renderCamera?: CameraRenderer;
  /** 以下は Storybook・動作確認で状態を作るための初期値 */
  initial?: {
    ui?: ReceptionUi;
    records?: DeviceRecord[];
    payQr?: PayQrState;
    scanError?: ScanError | null;
    cameraError?: CameraErrorKind | null;
    query?: string;
  };
};

/**
 * 受付（M9）の全画面。タブを隠し、モバイルは 1 画面ずつ、PC は左（カメラ・検索・後追い）と
 * 右（この端末の記録・グループ・決済 QR）の 2 カラムで出す。
 * 一覧（roster）を画面の正にし、記録・取り消し・受領の結果をそこへ反映する。
 * サーバーから新しい props が届いたら（最新にする・action の再検証）一覧を置き換える。
 */
export function ReceptionScreen(props: ReceptionScreenProps) {
  const { event } = props;
  if (receptionMode(event.status) === "closed") {
    return <ClosedView eventId={event.id} />;
  }
  return <OpenReception {...props} />;
}

function OpenReception({
  event,
  summary: serverSummary,
  roster: serverRoster,
  stripeEnabled,
  fetchedAt,
  actions,
  renderCamera,
  initial,
}: ReceptionScreenProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const fees: FeeSettings = event;
  const home = `/events/${event.id}`;
  const mode = receptionMode(event.status);

  // サーバーの props が変わったら置き換える（最新にする・再検証のあと）
  const [roster, setRoster] = useState(serverRoster);
  const [summary, setSummary] = useState(serverSummary);
  const [prevServer, setPrevServer] = useState({
    serverRoster,
    serverSummary,
  });
  if (
    prevServer.serverRoster !== serverRoster ||
    prevServer.serverSummary !== serverSummary
  ) {
    setPrevServer({ serverRoster, serverSummary });
    setRoster(serverRoster);
    setSummary(serverSummary);
  }

  const [ui, setUi] = useState<ReceptionUi>(
    initial?.ui ?? initialUi(event.status),
  );
  const dispatch = useCallback(
    (action: UiAction) =>
      setUi((prev) =>
        reduceUi(prev, action, { status: event.status, isDesktop }),
      ),
    [event.status, isDesktop],
  );

  const setPayQr = useCallback(
    (open: boolean) => dispatch({ type: "setPayQr", open }),
    [dispatch],
  );

  /** 受領・入金確認の結果を一覧へ返す（ポーリングの effect が依存するので安定させる） */
  const updatePayment = useCallback(
    (invitationId: string, payment: LookupPayment) =>
      setRoster((prev) =>
        prev.map((r) =>
          r.id === invitationId
            ? {
                ...r,
                paymentMethod: payment.paymentMethod,
                paidAt: payment.paidAt,
                paidMethod: payment.paidMethod,
                paidAmount: payment.paidAmount,
              }
            : r,
        ),
      ),
    [],
  );

  const [records, setRecords] = useState<DeviceRecord[]>(
    initial?.records ?? [],
  );
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [query, setQuery] = useState(initial?.query ?? "");
  const [blocked, setBlocked] = useState<SearchHit | null>(null);
  const [scanError, setScanError] = useState<ScanError | null>(
    initial?.scanError ?? null,
  );
  const [cameraError, setCameraError] = useState<CameraErrorKind | null>(
    initial?.cameraError ?? null,
  );
  const [cameraKey, setCameraKey] = useState(0);
  const [looking, setLooking] = useState(false);
  const gateRef = useRef<ScanGate>(null);
  const [isRefreshing, startRefresh] = useTransition();

  const arrived = summary.checkedInGuests + summary.checkedInCompanions;
  const expected = summary.totalAccepted + summary.totalCompanions;
  const view = mobileView(ui);
  const cameraOn = isCameraActive(ui, isDesktop) && cameraError === null;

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

  // ---------- 取り消し ----------
  const undoTargets = async (
    invitationId: string,
    targets: CheckInTarget[],
    recordId?: string,
  ) => {
    try {
      for (const t of targets) {
        const result = await actions.undo(
          invitationId,
          t.type,
          t.type === "companion" ? t.id : undefined,
        );
        if ("error" in result) {
          showActionError(result.code);
          return;
        }
        setSummary(result.summary);
        setRoster((prev) => applyCheckIn(prev, invitationId, [t], false, null));
      }
      if (recordId) {
        setRecords((prev) => prev.filter((r) => r.id !== recordId));
      }
      toast("来場の記録を取り消しました", { position: "top-center" });
    } catch {
      toast.error("取り消せませんでした", {
        description: "通信を確かめて、もう一度押してください。",
      });
    }
  };

  const undoRecord = (record: DeviceRecord) =>
    withPending(`undo:${record.id}`, () =>
      undoTargets(record.invitationId, record.targets, record.id),
    );

  // ---------- 記録 ----------
  const afterRecorded = (
    invitationId: string,
    recorded: { target: CheckInTarget; name: string }[],
    at: number,
  ) => {
    if (recorded.length === 0) return;
    const targets = recorded.map((r) => r.target);
    setRoster((prev) => applyCheckIn(prev, invitationId, targets, true, at));
    const record: DeviceRecord = {
      id: `${invitationId}:${at}:${Math.random().toString(36).slice(2, 8)}`,
      invitationId,
      label: recordLabel(recorded.map((r) => r.name)),
      at,
      targets,
    };
    setRecords((prev) => [record, ...prev].slice(0, 20));
    vibrate(10);
    toast.success(recordedMessage(recorded.map((r) => r.name)), {
      position: "top-center",
      duration: 6000,
      action: { label: "取り消す", onClick: () => void undoRecord(record) },
    });
  };

  const recordOne = (
    invitationId: string,
    key: string,
    target: CheckInTarget,
    name: string,
  ) =>
    withPending(key, async () => {
      try {
        const result = await actions.checkIn(
          invitationId,
          target.type,
          target.type === "companion" ? target.id : undefined,
        );
        if ("error" in result) {
          showActionError(result.code);
          return;
        }
        setSummary(result.summary);
        afterRecorded(invitationId, [{ target, name }], result.checkedInAt);
      } catch {
        toast.error("記録できませんでした", {
          description: "通信を確かめて、もう一度押してください。",
        });
      }
    });

  const recordBulk = (item: ReceptionRosterItem) =>
    withPending("bulk", async () => {
      try {
        const result = await actions.bulkCheckIn(item.id);
        if ("error" in result) {
          showActionError(result.code);
          return;
        }
        setSummary(result.summary);
        const recorded: { target: CheckInTarget; name: string }[] = [];
        if (result.guest.updated) {
          recorded.push({
            target: { type: "guest" },
            name: item.guestName ?? "名前未登録",
          });
        }
        for (const c of result.companions) {
          if (!c.updated) continue;
          recorded.push({
            target: { type: "companion", id: c.id },
            name: item.companions.find((x) => x.id === c.id)?.name ?? "",
          });
        }
        afterRecorded(item.id, recorded, result.checkedInAt);
      } catch {
        toast.error("記録できませんでした", {
          description: "通信を確かめて、もう一度押してください。",
        });
      }
    });

  // ---------- QR の読み取り（止めずに読み続ける） ----------
  const handleScan = async (text: string) => {
    const pass = passScanGate(gateRef.current, text, Date.now());
    gateRef.current = pass.gate;
    if (pass.ignore) return;
    const token = extractInvitationToken(text);
    if (!token) {
      setScanError({ code: "invalid_qr" });
      return;
    }
    setLooking(true);
    try {
      const result = await actions.lookup(token);
      if ("error" in result) {
        setScanError({
          code: result.code,
          guestName: result.guestName,
          inviterDisplayName: result.inviterDisplayName,
        });
        return;
      }
      setScanError(null);
      vibrate(10);
      setRoster((prev) =>
        upsertRosterItem(prev, rosterItemFromLookup(result.invitation)),
      );
      dispatch({
        type: "openGroup",
        invitationId: result.invitation.id,
        notice:
          result.code === "already_checked_in"
            ? {
                kind: "already",
                name: result.invitation.guestName ?? "",
                at: result.checkedInAt,
              }
            : null,
      });
    } catch {
      setScanError({ code: "not_found" });
    } finally {
      setLooking(false);
    }
  };

  const restartCamera = () => {
    setCameraError(null);
    setScanError(null);
    setCameraKey((k) => k + 1);
  };

  const openGroup = (invitationId: string) => {
    setBlocked(null);
    setScanError(null);
    dispatch({ type: "openGroup", invitationId, notice: null });
  };

  const refresh = () => startRefresh(() => router.refresh());

  // ---------- 組み立て ----------
  const selectedItem = ui.group
    ? roster.find((r) => r.id === ui.group?.invitationId)
    : undefined;
  const hits = useMemo(
    () => searchRoster(roster, query, fees),
    [roster, query, fees],
  );
  const attendees = useMemo(() => flattenAttendees(roster), [roster]);
  const followupPeople = useMemo(
    () => filterAttendees(attendees, query),
    [attendees, query],
  );

  const count = <ArrivalCount arrived={arrived} expected={expected} />;
  const twoCol = !(ui.left === "followup" && ui.group === null);
  const leftVisibleOnMobile =
    view === "scan" || view === "search" || view === "followup";

  const cameraOverlay = cameraError ? (
    <ScanAlert
      title={cameraErrorCopy[cameraError].title}
      action={
        cameraErrorCopy[cameraError].retry && (
          <Button size="sm" variant="outline" onClick={restartCamera}>
            もう一度試す
          </Button>
        )
      }
    >
      {cameraErrorCopy[cameraError].hint}
    </ScanAlert>
  ) : scanError ? (
    <ScanAlert title={receptionErrorCopy[scanError.code].title}>
      {scanError.guestName !== undefined &&
        `${scanError.guestName ?? "名前未登録"}さん ・ 招待: ${scanError.inviterDisplayName}。`}
      {receptionErrorCopy[scanError.code].hint}
    </ScanAlert>
  ) : looking ? (
    <ScanBusy />
  ) : null;

  const leftContent =
    ui.left === "search" ? (
      <NameSearch
        query={query}
        hits={hits}
        blocked={blocked}
        onQueryChange={(q) => {
          setQuery(q);
          setBlocked(null);
        }}
        onCancel={() => {
          setBlocked(null);
          dispatch({ type: "closeSearch" });
        }}
        onOpen={openGroup}
        onBlocked={setBlocked}
      />
    ) : ui.left === "followup" ? (
      <>
        <MobileTop
          left={<TopLink href={home}>戻る</TopLink>}
          title="来場の後追い"
          right={count}
        />
        <FollowupList
          query={query}
          people={followupPeople}
          notCheckedInCount={attendees.filter((a) => !a.checkedIn).length}
          pendingKeys={pendingKeys}
          onQueryChange={setQuery}
          onRecord={(p: Attendee) =>
            recordOne(p.invitationId, p.key, p.target, p.name)
          }
          onUndo={(p: Attendee) =>
            withPending(p.key, () => undoTargets(p.invitationId, [p.target]))
          }
          onScan={() => dispatch({ type: "openCamera" })}
        />
        <BottomActions>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => dispatch({ type: "openCamera" })}
          >
            QR で記録
          </Button>
        </BottomActions>
      </>
    ) : (
      <>
        <MobileTop
          left={
            mode === "followup" ? (
              <TopButton onClick={() => dispatch({ type: "nextPerson" })}>
                一覧へ
              </TopButton>
            ) : (
              <TopLink href={home}>終える</TopLink>
            )
          }
          title="受付"
          right={count}
        />
        <CameraArea
          className={cn(
            "flex-1 md:flex-none",
            ui.group ? "md:h-[320px]" : "md:h-[440px]",
          )}
          dimmed={isDesktop && ui.payQr}
          compact={ui.group !== null}
          video={
            cameraOn && renderCamera ? (
              <div key={cameraKey} className="size-full">
                {renderCamera({
                  onScan: (t) => void handleScan(t),
                  onError: setCameraError,
                })}
              </div>
            ) : undefined
          }
          overlay={isDesktop && ui.payQr ? undefined : cameraOverlay}
          caption={
            isDesktop && ui.payQr
              ? "決済 QR を出している間は読み取りを止めています"
              : ui.group
                ? undefined
                : "招待状の QR を枠に入れてください"
          }
        />
        <LastRecord
          record={records[0] ?? null}
          onOpen={(id) => openGroup(id)}
        />
        <div className="hidden items-center gap-2.5 md:flex">
          <Input
            type="text"
            enterKeyHint="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim() !== "") {
                dispatch({ type: "openSearch" });
              }
            }}
            placeholder="名前で探す（QR を出せない人）"
            aria-label="名前で探す（QR を出せない人）"
            className="flex-1"
          />
          <Button
            variant="outline"
            onClick={() => dispatch({ type: "openSearch" })}
          >
            探す
          </Button>
          {mode === "followup" && (
            <Button
              variant="quiet"
              onClick={() => dispatch({ type: "nextPerson" })}
            >
              一覧に戻る
            </Button>
          )}
        </div>
        <BottomActions>
          <Button
            variant="outline"
            size="lg"
            className="flex-1"
            onClick={() => dispatch({ type: "openSearch" })}
          >
            名前で探す
          </Button>
          <Button size="lg" className="flex-[1.4]" onClick={restartCamera}>
            スキャン
          </Button>
        </BottomActions>
      </>
    );

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <DesktopHeader
        home={home}
        name={event.name}
        followup={mode === "followup"}
        arrived={arrived}
        expected={expected}
        fetchedAt={fetchedAt}
        refreshing={isRefreshing}
        onRefresh={refresh}
      />
      <div
        className={cn(
          "flex flex-1 flex-col md:grid md:min-h-0",
          twoCol ? "md:grid-cols-[minmax(0,1fr)_440px]" : "md:grid-cols-1",
        )}
      >
        <section
          aria-label={ui.left === "followup" ? "来場の後追い" : "読み取り"}
          className={cn(
            "flex flex-1 flex-col md:gap-3.5",
            ui.left !== "followup" && "md:px-6 md:pt-2 md:pb-6",
            !leftVisibleOnMobile && "max-md:hidden",
          )}
        >
          {leftContent}
        </section>
        {twoCol && (
          <aside
            aria-label={ui.group ? "招待" : "この端末の記録"}
            className={cn(
              "flex flex-col md:rounded-tl-xl",
              ui.group && !ui.payQr ? "md:bg-paper" : "md:bg-ticket",
              leftVisibleOnMobile ? "max-md:hidden" : "max-md:flex-1",
            )}
          >
            {ui.group && selectedItem ? (
              <GroupPanel
                key={selectedItem.id}
                item={selectedItem}
                notice={ui.group.notice}
                fees={fees}
                canReceive={canReceivePayment(event.status)}
                stripeEnabled={stripeEnabled}
                actions={actions}
                pendingKeys={pendingKeys}
                count={count}
                initialPayQr={initial?.payQr}
                onPayQrChange={setPayQr}
                onPaid={updatePayment}
                onRecord={(p) =>
                  recordOne(selectedItem.id, p.key, p.target, p.name)
                }
                onUndo={(p) =>
                  withPending(p.key, () =>
                    undoTargets(selectedItem.id, [p.target]),
                  )
                }
                onBulk={() => recordBulk(selectedItem)}
                onNext={() => {
                  setScanError(null);
                  dispatch({ type: "nextPerson" });
                }}
                onSearch={() => dispatch({ type: "openSearch" })}
              />
            ) : (
              <div className="max-md:hidden">
                <DeviceRecords
                  records={records}
                  undoing={[...pendingKeys].some((k) => k.startsWith("undo:"))}
                  onUndo={(r) => void undoRecord(r)}
                />
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

// ============================================================
// グループ表示と決済 QR（右パネル / モバイルの 1 画面）
// ============================================================

function GroupPanel({
  item,
  notice,
  fees,
  canReceive,
  stripeEnabled,
  actions,
  pendingKeys,
  count,
  initialPayQr,
  onPayQrChange,
  onPaid,
  onRecord,
  onUndo,
  onBulk,
  onNext,
  onSearch,
}: {
  item: ReceptionRosterItem;
  notice: GroupNotice | null;
  fees: FeeSettings;
  canReceive: boolean;
  stripeEnabled: boolean;
  actions: ReceptionActions;
  pendingKeys: ReadonlySet<string>;
  count: React.ReactNode;
  initialPayQr?: PayQrState;
  onPayQrChange: (open: boolean) => void;
  onPaid: (invitationId: string, payment: LookupPayment) => void;
  onRecord: (person: GroupPerson) => void;
  onUndo: (person: GroupPerson) => void;
  onBulk: () => void;
  onNext: () => void;
  onSearch: () => void;
}) {
  const group = buildGroup(item, fees);
  const handlePaid = useCallback(
    (payment: LookupPayment) => onPaid(item.id, payment),
    [onPaid, item.id],
  );
  const flow = usePaymentFlow({
    invitationId: item.id,
    actions,
    onPaid: handlePaid,
    initial: initialPayQr,
  });

  // 決済 QR を出している間を画面に伝える（PC はカメラを止める）
  const payQrOpen = flow.qr.mode === "shown";
  useEffect(() => {
    onPayQrChange(payQrOpen);
  }, [payQrOpen, onPayQrChange]);

  if (flow.qr.mode === "shown") {
    return (
      <PayQrPanel
        title={group.title}
        amount={group.payment.due}
        url={flow.qr.url}
        exhausted={flow.qr.exhausted}
        pending={flow.isPending}
        partial={group.payment.paid}
        onBack={flow.close}
        onRecheck={flow.recheck}
        onRecordElectronic={flow.recordElectronic}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <MobileTop
        left={<TopButton onClick={onNext}>次の人</TopButton>}
        title="受付"
        right={count}
      />
      <div className="flex flex-col gap-3.5 px-[18px] pt-1 pb-3.5 md:px-6 md:pt-2 md:pb-6">
        <div className="hidden justify-end md:flex">
          <button type="button" onClick={onNext} className={linkClass}>
            次の人
          </button>
        </div>
        <GroupTicket
          group={group}
          notice={notice}
          pendingKeys={pendingKeys}
          onRecord={onRecord}
          onUndo={onUndo}
        />
        {group.remaining >= 2 && (
          <Button
            size="lg"
            className="w-full"
            disabled={pendingKeys.has("bulk")}
            aria-busy={pendingKeys.has("bulk")}
            onClick={onBulk}
          >
            {pendingKeys.has("bulk")
              ? "記録しています…"
              : `残り ${group.remaining} 名の来場を記録`}
          </Button>
        )}
        <PaymentSection
          payment={group.payment}
          canReceive={canReceive}
          stripeEnabled={stripeEnabled}
          qr={flow.qr}
          pending={flow.isPending}
          onShowQr={flow.showQr}
          onRecordElectronic={flow.recordElectronic}
        />
      </div>
      <div className="mt-auto">
        <BottomActions>
          <Button
            variant="outline"
            size="lg"
            className="flex-1"
            onClick={onSearch}
          >
            名前で探す
          </Button>
          <Button size="lg" className="flex-[1.4]" onClick={onNext}>
            スキャン
          </Button>
        </BottomActions>
      </div>
    </div>
  );
}

// ============================================================
// PC の上部（「受付を終える」・会名・来場数・最新にする）
// ============================================================

function DesktopHeader({
  home,
  name,
  followup,
  arrived,
  expected,
  fetchedAt,
  refreshing,
  onRefresh,
}: {
  home: string;
  name: string;
  followup: boolean;
  arrived: number;
  expected: number;
  fetchedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <header className="hidden items-center gap-4 px-6 py-3.5 md:flex">
      <TopLink href={home}>{followup ? "戻る" : "受付を終える"}</TopLink>
      <span className={cn(eyebrow, "text-[20px]")}>Reception</span>
      <h1 className="min-w-0 flex-1 truncate font-bold">
        {name}
        {followup && " ・ 来場の後追い"}
      </h1>
      <span className="text-[13px] text-ink2">来場</span>
      <ArrivalCount
        arrived={arrived}
        expected={expected}
        unit
        className="text-[22px]"
      />
      <span className="flex items-center gap-1.5 text-[12px] text-ink2">
        <span>
          <span className="font-num">{formatEpochTime(fetchedAt)}</span> 時点
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          className={cn(linkClass, "text-[12px]")}
        >
          {refreshing ? "更新しています…" : "最新にする"}
        </button>
      </span>
    </header>
  );
}

// ============================================================
// 開催前（URL で直接来たとき。ナビでは押せない）
// ============================================================

function ClosedView({ eventId }: { eventId: string }) {
  const copy = receptionErrorCopy.not_started;
  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <MobileTop
        left={<TopLink href={`/events/${eventId}`}>戻る</TopLink>}
        title="受付"
      />
      <header className="hidden items-center gap-4 px-6 py-3.5 md:flex">
        <TopLink href={`/events/${eventId}`}>戻る</TopLink>
        <span className={cn(eyebrow, "text-[20px]")}>Reception</span>
      </header>
      <div className="mx-auto flex w-full max-w-[560px] flex-col gap-3 px-[18px] py-6">
        <ScanAlert title={copy.title}>{copy.hint}</ScanAlert>
      </div>
    </div>
  );
}

// ============================================================
// 補助
// ============================================================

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
    paidAt: inv.payment.paidAt,
    paidMethod: inv.payment.paidMethod,
    paidAmount: inv.payment.paidAmount,
    companions: inv.companions,
  };
}

const DESKTOP_QUERY = "(min-width: 768px)";

/** PC 幅か。サーバーとハイドレーション中はモバイルとして描く */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(DESKTOP_QUERY);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}
