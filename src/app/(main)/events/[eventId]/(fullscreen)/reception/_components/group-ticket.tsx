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
import { css } from "@/styled-system/css";
import { AlreadyBadge, linkStyle } from "./reception-parts";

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
      css={css.raw({ shadow: { md: "0 0 0 1px var(--l-rule)" } })}
      aria-label={`${group.title}の来場`}
    >
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "1",
          px: "4",
          py: "3.5",
        })}
      >
        <span
          className={css({
            w: "fit-content",
            bg: "wine",
            px: "2",
            textStyle: "num",
            fontSize: "10px",
            color: "ticket",
            textTransform: "uppercase",
            lineHeight: "1.25rem",
            letterSpacing: "0.08em",
          })}
        >
          Guest
        </span>
        <h2
          className={css({
            overflowWrap: "break-word",
            fontWeight: "bold",
            fontSize: "18px",
          })}
        >
          {group.title}
        </h2>
        <span className={css({ fontSize: "12px", color: "ink2" })}>
          招待: {group.inviter}
        </span>
        {notice && (
          <div
            className={css({
              mt: "1",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "2",
            })}
          >
            <AlreadyBadge at={notice.at} />
            <span className={css({ fontSize: "12px", color: "ink2" })}>
              記録はそのままです
            </span>
          </div>
        )}
      </div>
      <TicketCut />
      <ul
        className={css({
          display: "flex",
          flexDirection: "column",
          px: "4",
          pt: "2",
          pb: "3.5",
        })}
      >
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
    <span
      className={css({
        display: "flex",
        minW: "0",
        flexWrap: "wrap",
        alignItems: "center",
        gapX: "2.5",
        gapY: "1",
      })}
    >
      <span
        aria-hidden="true"
        className={css(
          {
            display: "flex",
            size: "7",
            flex: "none",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "md",
          },
          person.checkedIn
            ? { bg: "wine", color: "ticket" }
            : { bg: "ticket", shadow: "inset 0 0 0 1.5px var(--l-line)" },
        )}
      >
        {person.checkedIn && (
          <Check weight="bold" className={css({ size: "4" })} />
        )}
      </span>
      <span className={css({ overflowWrap: "break-word" })}>
        {person.name}
        {person.target.type === "guest" && "（本人）"}
      </span>
      {person.afterParty && <Badge variant="wait">懇親会</Badge>}
    </span>
  );

  const rowStyle = css.raw({
    display: "flex",
    minH: "52px",
    w: "full",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "2.5",
    borderColor: "rule",
    borderBottomWidth: "1px",
    borderStyle: "dotted",
    py: "1.5",
    textAlign: "left",
    _last: { borderBottomWidth: "0" },
  });

  if (person.checkedIn) {
    return (
      <li className={css(rowStyle)}>
        {label}
        <span
          className={css({
            display: "flex",
            flex: "none",
            alignItems: "center",
            gap: "2",
            fontSize: "12px",
            color: "ink2",
          })}
        >
          {person.checkedInAt !== null && (
            <span className={css({ textStyle: "num" })}>
              {formatEpochTime(person.checkedInAt)}
            </span>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={onUndo}
            aria-label={`${person.name}の来場の記録を取り消す`}
            className={css(linkStyle)}
          >
            取り消す
          </button>
        </span>
      </li>
    );
  }
  return (
    <li
      className={css({
        borderColor: "rule",
        borderBottomWidth: "1px",
        borderStyle: "dotted",
        _last: { borderBottomWidth: "0" },
      })}
    >
      <button
        type="button"
        disabled={pending}
        onClick={onCheckIn}
        aria-label={`${person.name}の来場を記録`}
        aria-busy={pending}
        className={css(rowStyle, {
          borderBottomWidth: "0",
          transition: "colors",
          _hover: { bg: "wineTint/40" },
          _active: { bg: "wineTint" },
          _disabled: { opacity: "0.6" },
        })}
      >
        {label}
        <span
          className={css({ flex: "none", fontSize: "12px", color: "ink2" })}
        >
          {pending ? "記録しています…" : "押して記録"}
        </span>
      </button>
    </li>
  );
}
