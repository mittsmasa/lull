"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EventStatus } from "@/db/schema";
import { eventPath } from "@/lib/event-routes";
import { canReceivePayment } from "@/lib/event-status";
import { formatEpochTime } from "@/lib/format";
import type { FeeSettings } from "@/lib/payment";
import type {
  CheckInSummary,
  ReceptionRosterItem,
} from "@/lib/queries/invitations";
import {
  applyPayEvent,
  bulkCheckInKey,
  type CameraErrorKind,
  type CheckInPerson,
  cameraErrorCopy,
  filterAttendees,
  flattenAttendees,
  type GroupNotice,
  initialUi,
  isCameraActive,
  isPayQrShown,
  networkErrorCopy,
  type PayEvent,
  type PayQrState,
  type ReceptionMode,
  type ReceptionUi,
  receptionErrorCopy,
  reduceUi,
  type SearchHit,
  searchRoster,
  selectGroup,
  selectMobileView,
  selectReceptionMode,
  type UiAction,
} from "@/lib/reception";
import { css } from "@/styled-system/css";
import type { LookupPayment } from "../_actions";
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
  DeviceCheckIns,
  eyebrow,
  LastCheckIn,
  linkStyle,
  MobileTop,
  ScanAlert,
  ScanBusy,
  TopButton,
  TopLink,
} from "./reception-parts";
import { type ReceptionPreset, useReceptionPreset } from "./reception-preset";
import { usePaymentFlow } from "./use-payment-flow";
import { type ScanError, useReceptionCommands } from "./use-reception-commands";

export type ReceptionEvent = FeeSettings & {
  id: string;
  name: string;
  status: EventStatus;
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
};

/**
 * 受付（M9）の全画面。タブを隠し、モバイルは 1 画面ずつ、PC は左（カメラ・検索・後追い）と
 * 右（この端末の記録・グループ・決済 QR）の 2 カラムで出す。
 * 開催前はページ側で ReceptionClosed を出し、一覧も取らない（ここでも念のため閉じる）。
 */
export function ReceptionScreen(props: ReceptionScreenProps) {
  const mode = selectReceptionMode(props.event.status);
  if (mode === "closed") return <ReceptionClosed eventId={props.event.id} />;
  return <OpenReception {...props} mode={mode} />;
}

/** プリセットから画面の初期状態を作る。開く招待が一覧に無ければ投げる（見本の作り間違い） */
function presetUi(
  preset: ReceptionPreset | null,
  status: EventStatus,
  roster: ReceptionRosterItem[],
): ReceptionUi {
  const base = initialUi(status);
  if (!preset) return base;
  const group = preset.group;
  if (group && !roster.some((r) => r.id === group.invitationId)) {
    throw new Error(
      `ReceptionPreset: 招待 ${group.invitationId} が一覧にありません`,
    );
  }
  return {
    left: preset.left ?? base.left,
    group: group
      ? {
          invitationId: group.invitationId,
          notice: group.notice ?? null,
          pay: group.pay ?? { mode: "idle" },
        }
      : null,
  };
}

function OpenReception({
  event,
  mode,
  summary: serverSummary,
  roster: serverRoster,
  stripeEnabled,
  fetchedAt,
  actions,
  renderCamera,
}: ReceptionScreenProps & { mode: Exclude<ReceptionMode, "closed"> }) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const preset = useReceptionPreset();
  const fees: FeeSettings = event;
  const home = eventPath(event.id);

  const commands = useReceptionCommands({
    actions,
    serverRoster,
    serverSummary,
    clock: preset?.clock,
    initialCheckIns: preset?.checkIns,
    initialScanError: preset?.scanError,
  });
  const { roster, summary, checkIns, pendingKeys, scanError } = commands;

  const [ui, setUi] = useState<ReceptionUi>(() =>
    presetUi(preset, event.status, serverRoster),
  );
  const dispatch = useCallback(
    (action: UiAction) =>
      setUi((prev) =>
        reduceUi(prev, action, { status: event.status, isDesktop }),
      ),
    [event.status, isDesktop],
  );

  // 決済 QR の出来事。ポーリングの effect が依存するので、画面の幅に左右されず安定させる
  const dispatchPay = useCallback(
    (invitationId: string, payEvent: PayEvent) =>
      setUi((prev) => applyPayEvent(prev, invitationId, payEvent)),
    [],
  );

  const [query, setQuery] = useState(preset?.query ?? "");
  const [blocked, setBlocked] = useState<SearchHit | null>(null);
  const [cameraError, setCameraError] = useState<CameraErrorKind | null>(
    preset?.cameraError ?? null,
  );
  const [cameraKey, setCameraKey] = useState(0);
  const [isRefreshing, startRefresh] = useTransition();

  const arrived = summary.checkedInGuests + summary.checkedInCompanions;
  const expected = summary.totalAccepted + summary.totalCompanions;
  const payQrShown = isPayQrShown(ui);
  const view = selectMobileView(ui);
  const cameraOn = isCameraActive(ui, isDesktop) && cameraError === null;

  const handleScan = async (text: string) => {
    const opened = await commands.lookupScanned(text);
    if (opened) dispatch({ type: "openGroup", ...opened });
  };

  const restartCamera = () => {
    setCameraError(null);
    commands.restartScan();
    setCameraKey((k) => k + 1);
  };

  const openGroup = (invitationId: string) => {
    setBlocked(null);
    commands.clearScanError();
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
    <ScanErrorAlert error={scanError} />
  ) : commands.looking ? (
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
          attendeeCount={attendees.length}
          notCheckedInCount={attendees.filter((a) => !a.checkedIn).length}
          pendingKeys={pendingKeys}
          onQueryChange={setQuery}
          onCheckIn={(p) => commands.checkIn(p.invitationId, p)}
          onUndo={(p) => commands.undoCheckIn(p.invitationId, p)}
          onScan={() => dispatch({ type: "openCamera" })}
        />
        <BottomActions>
          <Button
            variant="outline"
            width="full"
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
          dimmed={isDesktop && payQrShown}
          compact={ui.group !== null}
          video={
            cameraOn && renderCamera ? (
              <div key={cameraKey} className={css({ size: "full" })}>
                {renderCamera({
                  onScan: (t) => void handleScan(t),
                  onError: setCameraError,
                })}
              </div>
            ) : undefined
          }
          overlay={isDesktop && payQrShown ? undefined : cameraOverlay}
          caption={
            isDesktop && payQrShown
              ? "決済 QR を出している間は読み取りを止めています"
              : ui.group
                ? undefined
                : "招待状の QR を枠に入れてください"
          }
        />
        <LastCheckIn
          checkIn={checkIns[0] ?? null}
          onOpen={(id) => openGroup(id)}
        />
        <div
          className={css({
            display: { base: "none", md: "flex" },
            alignItems: "center",
            gap: "2.5",
          })}
        >
          <div className={css({ display: "flex", minW: "0", flex: "1" })}>
            <Input
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                // 変換中に検索の画面へ切り替えると入力欄が替わって変換が切れるので、確定を待つ
                if (
                  !(e.nativeEvent as InputEvent).isComposing &&
                  e.target.value.trim() !== ""
                ) {
                  dispatch({ type: "openSearch" });
                }
              }}
              onCompositionEnd={(e) => {
                if (e.currentTarget.value.trim() !== "") {
                  dispatch({ type: "openSearch" });
                }
              }}
              placeholder="名前で探す（QR を出せない人）"
              aria-label="名前で探す（QR を出せない人）"
            />
          </div>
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
          <div className={css({ display: "flex", flex: "1" })}>
            <Button
              variant="outline"
              size="lg"
              width="full"
              onClick={() => dispatch({ type: "openSearch" })}
            >
              名前で探す
            </Button>
          </div>
          <div className={css({ display: "flex", flex: "1.4" })}>
            <Button size="lg" width="full" onClick={restartCamera}>
              スキャン
            </Button>
          </div>
        </BottomActions>
      </>
    );

  return (
    <div
      className={css({
        display: "flex",
        minH: "100dvh",
        flexDirection: "column",
        bg: "paper",
        color: "ink",
      })}
    >
      <DesktopHeader
        home={home}
        name={event.name}
        mode={mode}
        arrived={arrived}
        expected={expected}
        fetchedAt={fetchedAt}
        refreshing={isRefreshing}
        onRefresh={refresh}
      />
      <div
        className={css(
          {
            display: { base: "flex", md: "grid" },
            flex: "1",
            flexDirection: "column",
            minH: { md: "0" },
          },
          twoCol
            ? { gridTemplateColumns: { md: "minmax(0, 1fr) 440px" } }
            : { gridTemplateColumns: { md: "repeat(1, minmax(0, 1fr))" } },
        )}
      >
        <section
          aria-label={ui.left === "followup" ? "来場の後追い" : "読み取り"}
          className={css(
            {
              display: { base: "flex" },
              flex: "1",
              flexDirection: "column",
              gap: { md: "3.5" },
            },
            ui.left !== "followup" && {
              px: { md: "6" },
              pt: { md: "2" },
              pb: { md: "6" },
            },
            !leftVisibleOnMobile && { display: { mdDown: "none" } },
          )}
        >
          {leftContent}
        </section>
        {twoCol && (
          <aside
            aria-label={ui.group ? "招待" : "この端末の記録"}
            className={css(
              {
                display: { base: "flex" },
                flexDirection: "column",
                borderTopLeftRadius: { md: "xl" },
              },
              ui.group && !payQrShown
                ? { bg: { md: "paper" } }
                : { bg: { md: "ticket" } },
              leftVisibleOnMobile
                ? { display: { mdDown: "none" } }
                : { flex: { mdDown: "1" } },
            )}
          >
            {ui.group && selectedItem ? (
              <GroupPanel
                key={selectedItem.id}
                item={selectedItem}
                notice={ui.group.notice}
                pay={ui.group.pay}
                dispatchPay={dispatchPay}
                fees={fees}
                canReceive={canReceivePayment(event.status)}
                stripeEnabled={stripeEnabled}
                actions={actions}
                pendingKeys={pendingKeys}
                count={count}
                onPaid={commands.updatePayment}
                onCheckIn={(p) => commands.checkIn(selectedItem.id, p)}
                onUndo={(p) => commands.undoCheckIn(selectedItem.id, p)}
                onBulkCheckIn={() => commands.bulkCheckIn(selectedItem)}
                onNext={() => {
                  commands.clearScanError();
                  dispatch({ type: "nextPerson" });
                }}
                onSearch={() => dispatch({ type: "openSearch" })}
              />
            ) : ui.group ? (
              // 開いていた招待が再取得で一覧から消えた（無効化・削除など）
              <GroupGone
                count={count}
                onNext={() => {
                  commands.clearScanError();
                  dispatch({ type: "nextPerson" });
                }}
              />
            ) : (
              <div className={css({ display: { mdDown: "none" } })}>
                <DeviceCheckIns
                  checkIns={checkIns}
                  undoing={commands.undoingDeviceCheckIn}
                  onUndo={(c) => void commands.undoDeviceCheckIn(c)}
                />
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

/** 開いていた招待が一覧から外れたとき。モバイルで空の画面にせず、次の人へ戻れるようにする */
function GroupGone({
  count,
  onNext,
}: {
  count: React.ReactNode;
  onNext: () => void;
}) {
  return (
    <div
      className={css({ display: "flex", flex: "1", flexDirection: "column" })}
    >
      <MobileTop
        left={<TopButton onClick={onNext}>次の人</TopButton>}
        title="受付"
        right={count}
      />
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "3.5",
          px: { base: "18px", md: "6" },
          pt: { base: "1", md: "6" },
          pb: { base: "3.5", md: "6" },
        })}
      >
        <Notice live title="この招待は一覧から外れました">
          無効にされたか、削除された可能性があります。次の人の受付に進んでください。
        </Notice>
        <Button size="lg" width="full" onClick={onNext}>
          次の人
        </Button>
      </div>
    </div>
  );
}

/** 照会のエラー（カメラの上）。誰の招待か分かるときは名前と招待者も出す */
function ScanErrorAlert({ error }: { error: ScanError }) {
  if (error.code === "network") {
    const copy = networkErrorCopy.lookup;
    return <ScanAlert title={copy.title}>{copy.hint}</ScanAlert>;
  }
  const copy = receptionErrorCopy[error.code];
  return (
    <ScanAlert title={copy.title}>
      {error.who &&
        `${error.who.guestName ?? "名前未登録"}さん ・ 招待: ${error.who.inviterDisplayName}。`}
      {copy.hint}
    </ScanAlert>
  );
}

// ============================================================
// グループ表示と決済 QR（右パネル / モバイルの 1 画面）
// ============================================================

function GroupPanel({
  item,
  notice,
  pay,
  dispatchPay,
  fees,
  canReceive,
  stripeEnabled,
  actions,
  pendingKeys,
  count,
  onPaid,
  onCheckIn,
  onUndo,
  onBulkCheckIn,
  onNext,
  onSearch,
}: {
  item: ReceptionRosterItem;
  notice: GroupNotice | null;
  /** この招待の決済 QR（持ち主は画面の状態） */
  pay: PayQrState;
  dispatchPay: (invitationId: string, event: PayEvent) => void;
  fees: FeeSettings;
  canReceive: boolean;
  stripeEnabled: boolean;
  actions: ReceptionActions;
  pendingKeys: ReadonlySet<string>;
  count: React.ReactNode;
  onPaid: (invitationId: string, payment: LookupPayment) => void;
  onCheckIn: (person: CheckInPerson) => void;
  onUndo: (person: CheckInPerson) => void;
  onBulkCheckIn: () => void;
  onNext: () => void;
  onSearch: () => void;
}) {
  const group = selectGroup(item, fees);
  const handlePaid = useCallback(
    (payment: LookupPayment) => onPaid(item.id, payment),
    [onPaid, item.id],
  );
  const onPayEvent = useCallback(
    (event: PayEvent) => dispatchPay(item.id, event),
    [dispatchPay, item.id],
  );
  const flow = usePaymentFlow({
    invitationId: item.id,
    pay,
    onPayEvent,
    actions,
    onPaid: handlePaid,
  });
  const bulkPending = pendingKeys.has(bulkCheckInKey(item.id));

  if (pay.mode === "shown") {
    return (
      <PayQrPanel
        title={group.title}
        amount={group.payment.due}
        url={pay.url}
        exhausted={pay.exhausted}
        pending={flow.isPending}
        partial={group.payment.paid}
        onBack={flow.close}
        onRecheck={flow.recheck}
        onReceiveElectronic={flow.receiveElectronic}
      />
    );
  }

  return (
    <div
      className={css({ display: "flex", flex: "1", flexDirection: "column" })}
    >
      <MobileTop
        left={<TopButton onClick={onNext}>次の人</TopButton>}
        title="受付"
        right={count}
      />
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "3.5",
          px: { base: "18px", md: "6" },
          pt: { base: "1", md: "2" },
          pb: { base: "3.5", md: "6" },
        })}
      >
        <div
          className={css({
            display: { base: "none", md: "flex" },
            justifyContent: "flex-end",
          })}
        >
          <button type="button" onClick={onNext} className={css(linkStyle)}>
            次の人
          </button>
        </div>
        <GroupTicket
          group={group}
          notice={notice}
          pendingKeys={pendingKeys}
          onCheckIn={onCheckIn}
          onUndo={onUndo}
        />
        {group.remaining >= 2 && (
          <Button
            size="lg"
            width="full"
            disabled={bulkPending}
            aria-busy={bulkPending}
            onClick={onBulkCheckIn}
          >
            {bulkPending
              ? "記録しています…"
              : `残り ${group.remaining} 名の来場を記録`}
          </Button>
        )}
        <PaymentSection
          payment={group.payment}
          canReceive={canReceive}
          stripeEnabled={stripeEnabled}
          qr={pay}
          pending={flow.isPending}
          onShowQr={flow.showQr}
          onReceiveElectronic={flow.receiveElectronic}
        />
      </div>
      <div className={css({ mt: "auto" })}>
        <BottomActions>
          <div className={css({ display: "flex", flex: "1" })}>
            <Button variant="outline" size="lg" width="full" onClick={onSearch}>
              名前で探す
            </Button>
          </div>
          <div className={css({ display: "flex", flex: "1.4" })}>
            <Button size="lg" width="full" onClick={onNext}>
              スキャン
            </Button>
          </div>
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
  mode,
  arrived,
  expected,
  fetchedAt,
  refreshing,
  onRefresh,
}: {
  home: string;
  name: string;
  mode: Exclude<ReceptionMode, "closed">;
  arrived: number;
  expected: number;
  fetchedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const followup = mode === "followup";
  return (
    <header
      className={css({
        display: { base: "none", md: "flex" },
        alignItems: "center",
        gap: "4",
        px: "6",
        py: "3.5",
      })}
    >
      <TopLink href={home}>{followup ? "戻る" : "受付を終える"}</TopLink>
      <span className={css(eyebrow, { fontSize: "20px" })}>Reception</span>
      <h1
        className={css({
          minW: "0",
          flex: "1",
          truncate: true,
          fontWeight: "bold",
        })}
      >
        {name}
        {followup && " ・ 来場の後追い"}
      </h1>
      <span className={css({ fontSize: "13px", color: "ink2" })}>来場</span>
      <ArrivalCount
        arrived={arrived}
        expected={expected}
        unit
        css={css.raw({ fontSize: "22px" })}
      />
      <span
        className={css({
          display: "flex",
          alignItems: "center",
          gap: "1.5",
          fontSize: "12px",
          color: "ink2",
        })}
      >
        <span>
          <span className={css({ textStyle: "num" })}>
            {formatEpochTime(fetchedAt)}
          </span>{" "}
          時点
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-busy={refreshing}
          className={css(linkStyle, { fontSize: "12px" })}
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

export function ReceptionClosed({ eventId }: { eventId: string }) {
  const copy = receptionErrorCopy.not_started;
  return (
    <div
      className={css({
        display: "flex",
        minH: "100dvh",
        flexDirection: "column",
        bg: "paper",
        color: "ink",
      })}
    >
      <MobileTop
        left={<TopLink href={eventPath(eventId)}>戻る</TopLink>}
        title="受付"
      />
      <header
        className={css({
          display: { base: "none", md: "flex" },
          alignItems: "center",
          gap: "4",
          px: "6",
          py: "3.5",
        })}
      >
        <TopLink href={eventPath(eventId)}>戻る</TopLink>
        <span className={css(eyebrow, { fontSize: "20px" })}>Reception</span>
      </header>
      <div
        className={css({
          mx: "auto",
          display: "flex",
          w: "full",
          maxW: "560px",
          flexDirection: "column",
          gap: "3",
          px: "18px",
          py: "6",
        })}
      >
        <ScanAlert title={copy.title}>{copy.hint}</ScanAlert>
      </div>
    </div>
  );
}

// ============================================================
// 補助
// ============================================================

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
