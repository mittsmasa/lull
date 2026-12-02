"use client";

import { useState } from "react";
import { QrCode } from "@/app/_components/qr-code";
import { Ticket } from "@/components/lull/ticket";
import { inviteLinkClass } from "./invite-parts";

/** 終演後の入場パス。来場の後追い記録に備えて残すが、畳んでおく */
export function PassToggle({ qrPath }: { qrPath: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className={`${inviteLinkClass} self-start`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "入場パスを閉じる" : "入場パスを開く"}
      </button>
      {open && (
        <Ticket
          raised
          className="flex flex-col items-center gap-2 p-4 text-center"
        >
          <QrCode path={qrPath} size={160} alt="入場用の QR コード" />
          <span className="text-ink2 text-xs">
            受付のスタッフにこのコードをお見せください
          </span>
        </Ticket>
      )}
    </div>
  );
}
