import { cn } from "@/lib/utils";

/**
 * 埋まり具合のメーター（.la-meter）。座席の埋まりなど。
 * 読み上げはネイティブの meter に任せ、見た目は飾りの棒で描く。
 */
export function Meter({
  value,
  max,
  label,
  className,
}: {
  value: number;
  max: number;
  /** 読み上げ用の名前（例: 座席の埋まり） */
  label: string;
  className?: string;
}) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={className}>
      <meter
        className="sr-only"
        aria-label={label}
        value={value}
        min={0}
        max={max}
      />
      <div
        aria-hidden="true"
        className={cn("h-2 overflow-hidden rounded bg-rule")}
      >
        <i
          className="block h-full bg-wine"
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
