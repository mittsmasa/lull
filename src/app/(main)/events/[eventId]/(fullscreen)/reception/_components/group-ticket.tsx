import { Check } from "@phosphor-icons/react";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Badge } from "@/components/ui/badge";
import { formatEpochTime } from "@/lib/format";
import {
  bulkCheckInKey,
  type GroupNotice,
  type GroupPerson,
  type GroupView,
} from "@/lib/reception";
import { cn } from "@/lib/utils";
import { AlreadyBadge, linkClass } from "./reception-parts";

/**
 * グループ表示の半券（M9-group、.la-ticket は傾けない）。
 * 照会は招待単位、記録は人単位。未記録の行は押すとその場で記録し、確認は置かない
 * （直後のトーストで取り消す）。記録済みの行は時刻と「取り消す」。
 */
export function GroupTicket({
  group,
  notice,
  pendingKeys,
  onCheckIn,
  onUndo,
}: {
  group: GroupView;
  notice: GroupNotice | null;
  /** 送信中のキー（GroupPerson.key と bulkCheckInKey） */
  pendingKeys: ReadonlySet<string>;
  onCheckIn: (person: GroupPerson) => void;
  onUndo: (person: GroupPerson) => void;
}) {
  const bulkPending = pendingKeys.has(bulkCheckInKey(group.invitationId));
  return (
    <Ticket
      className="md:shadow-[0_0_0_1px_var(--l-rule)]"
      aria-label={`${group.title}の来場`}
    >
      <div className="flex flex-col gap-1 px-4 py-3.5">
        <span className="w-fit bg-wine px-2 font-num text-[10px] text-ticket uppercase leading-5 tracking-[0.08em]">
          Guest
        </span>
        <h2 className="break-words font-bold text-[18px]">{group.title}</h2>
        <span className="text-[12px] text-ink2">招待: {group.inviter}</span>
        {notice && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <AlreadyBadge at={notice.at} />
            <span className="text-[12px] text-ink2">記録はそのままです</span>
          </div>
        )}
      </div>
      <TicketCut />
      <ul className="flex flex-col px-4 pt-2 pb-3.5">
        {group.persons.map((p) => (
          <PersonRow
            key={p.key}
            person={p}
            pending={pendingKeys.has(p.key) || bulkPending}
            onCheckIn={() => onCheckIn(p)}
            onUndo={() => onUndo(p)}
          />
        ))}
      </ul>
    </Ticket>
  );
}

function PersonRow({
  person,
  pending,
  onCheckIn,
  onUndo,
}: {
  person: GroupPerson;
  pending: boolean;
  onCheckIn: () => void;
  onUndo: () => void;
}) {
  const label = (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <span
        aria-hidden="true"
        className={cn(
          "flex size-7 flex-none items-center justify-center rounded-md",
          person.checkedIn
            ? "bg-wine text-ticket"
            : "bg-ticket shadow-[inset_0_0_0_1.5px_var(--l-line)]",
        )}
      >
        {person.checkedIn && <Check weight="bold" className="size-4" />}
      </span>
      <span className="break-words">
        {person.name}
        {person.target.type === "guest" && "（本人）"}
      </span>
      {person.afterParty && <Badge variant="wait">懇親会</Badge>}
    </span>
  );

  const rowClass =
    "flex min-h-[52px] w-full items-center justify-between gap-2.5 border-rule border-b border-dotted py-1.5 text-left last:border-b-0";

  if (person.checkedIn) {
    return (
      <li className={rowClass}>
        {label}
        <span className="flex flex-none items-center gap-2 text-[12px] text-ink2">
          {person.checkedInAt !== null && (
            <span className="font-num">
              {formatEpochTime(person.checkedInAt)}
            </span>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={onUndo}
            aria-label={`${person.name}の来場の記録を取り消す`}
            className={linkClass}
          >
            取り消す
          </button>
        </span>
      </li>
    );
  }
  return (
    <li className="border-rule border-b border-dotted last:border-b-0">
      <button
        type="button"
        disabled={pending}
        onClick={onCheckIn}
        aria-label={`${person.name}の来場を記録`}
        aria-busy={pending}
        className={cn(
          rowClass,
          "border-b-0 transition-colors hover:bg-wine-tint/40 active:bg-wine-tint disabled:opacity-60",
        )}
      >
        {label}
        <span className="flex-none text-[12px] text-ink2">
          {pending ? "記録しています…" : "押して記録"}
        </span>
      </button>
    </li>
  );
}
