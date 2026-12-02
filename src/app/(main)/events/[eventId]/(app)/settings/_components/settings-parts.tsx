import Link from "next/link";
import type { EventStatus } from "@/db/schema";
import { eventPath } from "@/lib/event-routes";

export type SettingsEvent = {
  id: string;
  name: string;
  status: EventStatus;
  startDatetime: string;
  openDatetime: string | null;
  venue: string;
  address: string | null;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyVenue: string | null;
  afterPartyStartTime: string | null;
  afterPartyFee: number;
  paymentNote: string | null;
};

export const settingsEyebrow =
  "font-cond text-[15px] text-wine tracking-[0.04em]";

/**
 * 設定のモバイルの上部バー（戻る / 設定 / 主操作）。
 * 設定ではイベントの枠の上部バーを出さず、この画面がバーを持つ。
 */
export function SettingsTopBar({
  eventId,
  action,
}: {
  eventId: string;
  /** 右端の主操作（保存）。読むだけのときは無い */
  action?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 bg-paper px-[18px] py-2.5 md:hidden">
      <Link
        href={eventPath(eventId)}
        className="text-[13px] text-ink underline underline-offset-[3px]"
      >
        戻る
      </Link>
      <h1 className="text-center font-bold text-[15px]">設定</h1>
      <div className="flex justify-end">{action}</div>
    </header>
  );
}

/** PC の見出し（Settings / 設定） */
export function SettingsHeading({ children }: { children?: React.ReactNode }) {
  return (
    <div className="hidden items-end justify-between gap-4 md:flex">
      <div className="flex flex-col gap-1">
        <span className={settingsEyebrow}>Settings</span>
        <h1 className="font-bold text-[22px] leading-snug">設定</h1>
      </div>
      {children}
    </div>
  );
}
