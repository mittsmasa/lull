import { cn } from "@/lib/utils";

/**
 * 半券。切り取り線（TicketCut）で上下に分ける。
 * 招待状の入場パスは少し傾ける（tilt）。当日の QR・出演者の参加・受付は傾けない。
 */
export function Ticket({
  tilt = false,
  raised = false,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  tilt?: boolean;
  /** 紙から少し浮かせる影（招待状側） */
  raised?: boolean;
}) {
  return (
    <div
      data-slot="ticket"
      className={cn(
        "relative overflow-hidden rounded-md bg-ticket",
        raised && "shadow-[0_2px_0_rgba(43,34,32,0.12)]",
        tilt && "-rotate-[1.5deg] motion-reduce:rotate-0",
        className,
      )}
      {...props}
    />
  );
}

/**
 * 切り取り線。両端を縁ごと半円に切り取る。
 * 半円の色は置かれた面の色（既定は紙）に合わせる。
 */
export function TicketCut({
  className,
  hole = "paper",
}: {
  className?: string;
  /** 半券が置かれた面の色 */
  hole?: "paper" | "wine";
}) {
  const holeClass =
    hole === "wine"
      ? "before:bg-wine after:bg-wine"
      : "before:bg-paper after:bg-paper";
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative mx-3.5 h-0 border-t-2 border-dashed border-rule",
        "before:absolute before:-top-3 before:-left-[25px] before:size-[22px] before:rounded-full",
        "after:absolute after:-top-3 after:-right-[25px] after:size-[22px] after:rounded-full",
        holeClass,
        className,
      )}
    />
  );
}

/**
 * 半券の中の見出し付きの値（日時・会場など）。
 * - plain: 見出しは小さな欧文、値は太字（.la。出演者の参加・管理画面）
 * - pass: 見出しをワインの札（.lv-tab）にし、値は標準の太さ（招待状の入場パス）
 *
 * どちらも長い値（会場名・URL）は枠の中で折り返す
 */
export function TicketField({
  label,
  variant = "plain",
  children,
  className,
}: {
  label: string;
  variant?: "plain" | "pass";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span
        className={cn(
          "font-num text-[10px] uppercase tracking-[0.08em]",
          variant === "plain" && "text-ink2",
          variant === "pass" &&
            "inline-flex h-5 items-center self-start whitespace-nowrap bg-wine px-2 text-ticket",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "min-w-0 [overflow-wrap:anywhere]",
          variant === "plain" && "font-bold text-ink",
        )}
      >
        {children}
      </span>
    </div>
  );
}
