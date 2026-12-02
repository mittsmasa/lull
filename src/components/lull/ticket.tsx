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

/** 半券の中の小さな見出し付きの値（日時・会場など） */
export function TicketField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="font-num text-[10px] text-ink2 uppercase tracking-[0.08em]">
        {label}
      </span>
      <span className="font-bold text-ink">{children}</span>
    </div>
  );
}
