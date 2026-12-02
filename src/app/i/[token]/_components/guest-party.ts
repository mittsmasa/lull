import type { InvitationForResponse } from "@/lib/queries/invitations";

type Party = Pick<
  InvitationForResponse,
  | "guestName"
  | "afterPartyAttendance"
  | "companions"
  | "checkedIn"
  | "checkedInAt"
>;

/** 本人の呼び名。名前が無い招待（代理で進めた等）でも行を作れるようにする */
export function selfName(party: Pick<Party, "guestName">): string {
  return party.guestName ?? "ご本人";
}

/** 半券の Guest 欄（「山田 太郎 ほか 2 名」） */
export function partyLabel(party: Party): string {
  const n = party.companions.length;
  return n > 0 ? `${selfName(party)} ほか ${n} 名` : selfName(party);
}

/** 入場できる人数（本人 + 同伴者） */
export function admitCount(party: Party): number {
  return 1 + party.companions.length;
}

/** 回答の人ごとの並び（「山田 太郎（懇親会）・山田 花子」） */
export function answerSummary(party: Party): string {
  const self = `${selfName(party)}${party.afterPartyAttendance === "attending" ? "（懇親会）" : ""}`;
  const others = party.companions.map(
    (c) => `${c.name}${c.afterPartyAttending ? "（懇親会）" : ""}`,
  );
  return [self, ...others].join("・");
}

export type PartyMember = {
  key: string;
  name: string;
  isSelf: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterParty: boolean;
};

/** 受付の記録を人ごとに並べる（本人が先頭） */
export function partyMembers(party: Party): PartyMember[] {
  return [
    {
      key: "self",
      name: selfName(party),
      isSelf: true,
      checkedIn: party.checkedIn,
      checkedInAt: party.checkedIn ? party.checkedInAt : null,
      afterParty: party.afterPartyAttendance === "attending",
    },
    ...party.companions.map((c) => ({
      key: c.id,
      name: c.name,
      isSelf: false,
      checkedIn: c.checkedIn,
      checkedInAt: c.checkedIn ? c.checkedInAt : null,
      afterParty: c.afterPartyAttending,
    })),
  ];
}
