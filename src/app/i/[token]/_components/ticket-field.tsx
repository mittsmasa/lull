import { cn } from "@/lib/utils";
import { InviteTab } from "./invite-parts";

/** 半券の中の見出し付きの値（見出しは .lv-tab） */
export function PassField({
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
      <InviteTab>{label}</InviteTab>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </div>
  );
}
