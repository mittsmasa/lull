import Link from "next/link";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { formatEpochTime } from "@/lib/format";
import { checkInLabel, type DeviceCheckIn } from "@/lib/reception";
import { cn } from "@/lib/utils";

/** 受付の画面で共有する小さな部品（.la-top、.la-cam、This device など） */

export const eyebrow = "font-cond text-[15px] text-wine tracking-[0.04em]";
export const linkClass =
  "text-[13px] text-ink underline underline-offset-[3px] disabled:opacity-60";

/** 来場数「18 / 28」。数字は省略しない */
export function ArrivalCount({
  arrived,
  expected,
  unit = false,
  className,
}: {
  arrived: number;
  expected: number;
  /** PC は「名」まで付ける */
  unit?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn("whitespace-nowrap font-num", className)}
      role="status"
      aria-label={`来場 ${arrived} / ${expected} 名`}
    >
      <b className="font-medium text-ink">{arrived}</b> / {expected}
      {unit && " 名"}
    </span>
  );
}

/** モバイルの上部バー（.la-top）。左に戻る操作、中央に見出し、右に来場数 */
export function MobileTop({
  left,
  title,
  right,
}: {
  left: React.ReactNode;
  title: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-14 items-center gap-2.5 px-[18px] py-3.5 md:hidden">
      <div className="flex w-[72px] flex-none justify-start">{left}</div>
      <h1 className="min-w-0 flex-1 truncate text-center font-bold text-[15px]">
        {title}
      </h1>
      <div className="flex w-[72px] flex-none justify-end text-[15px]">
        {right}
      </div>
    </div>
  );
}

export function TopLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <Link href={href} className={linkClass}>
      {children}
    </Link>
  );
}

export function TopButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: string;
}) {
  return (
    <button type="button" onClick={onClick} className={linkClass}>
      {children}
    </button>
  );
}

/** 親指の届く下端の操作（モバイルだけ） */
export function BottomActions({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 px-4 pt-2.5 pb-[calc(16px+env(safe-area-inset-bottom))] md:hidden">
      {children}
    </div>
  );
}

/**
 * カメラの面（.la-cam）。映像は video、照会エラーは overlay としてカメラの上に重ねる。
 * エラーは上端に固定し、照準の位置を動かさない。モバイルは残りの高さを埋める
 */
export function CameraArea({
  video,
  overlay,
  caption,
  dimmed = false,
  compact = false,
}: {
  video?: React.ReactNode;
  overlay?: React.ReactNode;
  caption?: React.ReactNode;
  /** 決済 QR を出している間（PC）。読み取りを止めている */
  dimmed?: boolean;
  /** PC でグループを開いているとき。面を低くし、照準を小さくする */
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex min-h-[320px] flex-1 flex-col items-center justify-center gap-4 overflow-hidden bg-ink text-paper md:flex-none md:rounded-xl",
        compact ? "md:h-[320px]" : "md:h-[440px]",
        dimmed && "opacity-55",
      )}
    >
      {video && (
        <div className="absolute inset-0 [&_canvas]:hidden [&_video]:!h-full [&_video]:!w-full [&_video]:object-cover">
          {video}
        </div>
      )}
      {!dimmed && (
        <div
          aria-hidden="true"
          className={cn(
            "relative rounded-[20px] shadow-[inset_0_0_0_3px_var(--l-card)]",
            compact ? "size-40" : "size-[220px]",
          )}
        />
      )}
      {caption && (
        <span className="relative px-6 text-center text-[13px] [text-shadow:0_1px_4px_rgba(43,34,32,0.6)]">
          {caption}
        </span>
      )}
      {overlay && (
        <div className="absolute inset-x-4 top-5 z-10 mx-auto max-w-[360px] text-ink">
          {overlay}
        </div>
      )}
    </div>
  );
}

/** 照会・カメラのエラー（「!」付きのワインの枠）。次の QR を読めば消える */
export function ScanAlert({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <Notice
      live
      title={title}
      className="shadow-[0_6px_18px_rgba(43,34,32,0.24)]"
    >
      {children}
      {action && <div className="mt-2">{action}</div>}
    </Notice>
  );
}

/** 照会中の知らせ（カメラの上） */
export function ScanBusy() {
  return (
    <div
      role="status"
      className="mx-auto w-fit rounded-full bg-ticket px-3 py-1 font-bold text-[12px] text-ink"
    >
      照会しています…
    </div>
  );
}

/** モバイル: この端末で最後に記録した来場（.la-surface.is-tight） */
export function LastCheckIn({
  checkIn,
  onOpen,
}: {
  checkIn: DeviceCheckIn | null;
  onOpen: (invitationId: string) => void;
}) {
  if (!checkIn) return null;
  return (
    <section
      aria-label="この端末で最後に記録"
      className="px-[18px] pt-3.5 pb-1.5 md:hidden"
    >
      <div className="flex flex-col gap-1 rounded-[10px] bg-ticket px-3.5 py-3">
        <div className="flex items-center justify-between gap-2.5">
          <span aria-hidden="true" className="text-[13px] text-ink2">
            この端末で最後に記録
          </span>
          <button
            type="button"
            className={linkClass}
            onClick={() => onOpen(checkIn.invitationId)}
          >
            開く
          </button>
        </div>
        <span>
          <b>{checkInLabel(checkIn.persons.map((p) => p.name))}</b>{" "}
          <span className="font-num text-[12px] text-ink2">
            {formatEpochTime(checkIn.at)}
          </span>
        </span>
      </div>
    </section>
  );
}

/** PC: この端末で記録した来場（新しい順に 3 件。いちばん新しい記録だけ取り消せる） */
export function DeviceCheckIns({
  checkIns,
  undoing,
  onUndo,
}: {
  /** 一覧と突き合わせ済みの記録（selectDeviceCheckIns） */
  checkIns: DeviceCheckIn[];
  undoing: boolean;
  onUndo: (checkIn: DeviceCheckIn) => void;
}) {
  const shown = checkIns.slice(0, 3);
  return (
    <div className="flex flex-col gap-3 px-8 py-6">
      <span className={eyebrow}>This device</span>
      {shown.length === 0 ? (
        <p className="text-[13px] text-ink2">
          この端末で記録した人はまだいません。QR
          を読むか、名前で探して記録します。
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((r, i) => (
            <li key={r.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 break-words">
                {checkInLabel(r.persons.map((p) => p.name))}
              </span>
              <span className="flex flex-none items-center gap-2 font-num text-[12px] text-ink2">
                {formatEpochTime(r.at)}
                {i === 0 && (
                  <button
                    type="button"
                    disabled={undoing}
                    onClick={() => onUndo(r)}
                    className={cn(linkClass, "font-sans")}
                  >
                    取り消す
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className="text-[12px] text-ink2">
        ほかの端末で記録した来場は「最新にする」で反映されます。
      </span>
    </div>
  );
}

/** 「18:42 に来場済みです」。注意ではなく情報なので塗りのラベルで出す */
export function AlreadyBadge({ at }: { at: number }) {
  return (
    <Badge variant="yes" role="status">
      <span className="font-num">{formatEpochTime(at)}</span> に来場済みです
    </Badge>
  );
}
