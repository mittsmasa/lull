"use client";

import { useState } from "react";
import { QrCode } from "@/app/_components/qr-code";
import { Ticket } from "@/components/lull/ticket";
import { css } from "@/styled-system/css";
import { inviteLinkStyle } from "./invite-parts";

/** 終演後の入場パス。来場の後追い記録に備えて残すが、畳んでおく */
export function PassToggle({ qrPath }: { qrPath: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={css({ display: "flex", flexDirection: "column", gap: "3" })}
    >
      <button
        type="button"
        className={css(inviteLinkStyle, { alignSelf: "flex-start" })}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "入場パスを閉じる" : "入場パスを開く"}
      </button>
      {open && (
        <Ticket
          raised
          css={css.raw({
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "2",
            p: "4",
            textAlign: "center",
          })}
        >
          <QrCode path={qrPath} size={160} alt="入場用の QR コード" />
          <span className={css({ color: "ink2", fontSize: "xs" })}>
            受付のスタッフにこのコードをお見せください
          </span>
        </Ticket>
      )}
    </div>
  );
}
