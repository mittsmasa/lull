import { cn } from "@/lib/utils";

/**
 * 骨格の 1 本。文字や部品が入る場所を、罫の色の角丸の棒で示す。
 * 大きさと角の丸みは `className` で決める（例: `h-4 w-1/2`、`h-[46px] w-full rounded-md`）。
 * 骨格は置く場所ごとに形が違うので、ここだけは className で寸法を受け取る。
 */
export function Bone({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block h-4 rounded bg-rule motion-safe:animate-pulse",
        className,
      )}
    />
  );
}

/**
 * 読み込み中の領域。読み上げでは「{subject}を読み込んでいます」と伝え、
 * 見た目は 400ms 待ってから 300ms かけて opacity で出す（短い待ちではちらつかせない）。
 * 中には `Bone` と、実物と同じ枠（券の地、区切り線など）を置く。
 */
export function LoadingRegion({
  subject,
  className,
  children,
}: {
  /** 読み込んでいるもの。「招待」「設定」など */
  subject: string;
  /** 実物と同じ並びにするための枠の className */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn("lull-skeleton-in", className)}
    >
      <span className="sr-only">{subject}を読み込んでいます</span>
      {children}
    </div>
  );
}

/**
 * 1 行の文字の骨格。実物の文字と同じ大きさと行の高さの class を `text` に渡すと、
 * 行の箱は実物と同じ高さ（1lh）になり、棒は字の高さ（0.8em）で縦の中央に置かれる。
 * 幅は `className` で決める（例: `<TextBone text="text-[15px]" className="w-24" />`）。
 */
export function TextBone({
  text,
  className,
}: {
  /** 実物の文字の大きさと行の高さ（例: `text-xs`、`font-bold text-lg leading-snug`） */
  text?: string;
  /** 棒の幅など */
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("flex h-lh items-center", text)}>
      <Bone className={cn("h-[0.8em]", className)} />
    </span>
  );
}
