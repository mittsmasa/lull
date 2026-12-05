// 残すのは、oracle の法則（tests/oracles/invitation-response-mail.oracle.test.ts）が
// 種類の区別しか見ないために見分けられない、種類の入れ違いだけ。
import { describe, expect, it } from "vite-plus/test";
import { calcBilling } from "@/lib/payment";
import { buildInvitationResponseMail } from "./invitation-response";

const baseInput = {
  eventName: "春の発表会",
  guestName: "山田花子",
  guestEmail: "hanako@example.com",
  attendance: "accepted" as const,
  prevStatus: "pending" as const,
  companionNames: ["山田太郎"],
  invitationUrl: "https://example.com/i/token123",
};

const billing = calcBilling(
  { attendanceFee: 500, afterPartyEnabled: true, afterPartyFee: 1000 },
  {
    status: "accepted",
    companionCount: 1,
    afterPartyAttendance: "attending",
    afterPartyCompanionCount: 1,
  },
);

describe("buildInvitationResponseMail", () => {
  it("prepaid 選択時はオンライン決済の導線を案内する", () => {
    const mail = buildInvitationResponseMail({
      ...baseInput,
      billing,
      paymentMethod: "prepaid",
    });
    expect(mail.text).toContain("オンラインで支払う");
  });

  it("件名と本文を「欠席」でそろえる（招待状の画面と同じ言葉）", () => {
    const mail = buildInvitationResponseMail({
      ...baseInput,
      attendance: "declined",
      companionNames: [],
    });
    expect(mail.subject).toContain("欠席を承りました");
    expect(mail.text).toContain("- 発表会: 欠席");
    expect(mail.text).not.toContain("辞退");
  });
});
