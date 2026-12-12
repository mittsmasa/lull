import {
  eyebrowClass,
  PageBody,
  PageHeadSkeleton,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { cn } from "@/lib/utils";

/** 絞り込みのチップと発行者のメニューの幅（出席・欠席は PC だけ） */
const CHIPS = [
  { key: "all", w: "w-[74px]" },
  { key: "pending", w: "w-[75px]" },
  { key: "accepted", w: "hidden w-[61px] md:block" },
  { key: "declined", w: "hidden w-[60px] md:block" },
  { key: "unpaid", w: "w-[75px]" },
  { key: "refund", w: "w-[88px]" },
  { key: "issuer", w: "w-[99px]" },
];

/** 行ごとの宛名の幅と、未回答（PC はリンクのコピーのボタン）か */
const ROWS = [
  { key: "a", name: "w-28", pending: false },
  { key: "b", name: "w-20", pending: true },
  { key: "c", name: "w-14", pending: false },
  { key: "d", name: "w-20", pending: false },
  { key: "e", name: "w-16", pending: true },
  { key: "f", name: "w-16", pending: false },
];

/** InvitationTable の列（宛名・発行・出欠・人数・懇親会・請求・受領・印と操作） */
const tableGrid =
  "grid grid-cols-[22%_12.5%_13%_5.5%_8.5%_9.5%_6.5%_minmax(0,1fr)] items-center";

/** 招待一覧の本文。見出し・集計・絞り込み・一覧（モバイルは 2 段の行、PC は表） */
function InvitationsBody() {
  return (
    <PageBody>
      <PageHeadSkeleton
        eyebrowWidth="w-24"
        titleWidth="w-10 md:w-12"
        action={
          <Bone className="h-9 w-[89px] rounded-md md:h-11 md:w-[106px]" />
        }
      />
      <div className="flex flex-col rounded-lg bg-ticket px-3.5 py-3 text-[13px] md:bg-paper">
        <TextBone className="w-full md:w-[420px]" />
        <TextBone text="md:hidden" className="w-1/2" />
      </div>
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {CHIPS.map(({ key, w }) => (
            <Bone key={key} className={cn("h-8 rounded-full", w)} />
          ))}
        </div>
        <Bone className="h-11 w-full rounded-md md:w-[220px]" />
      </div>

      <div className="flex flex-col md:hidden">
        {ROWS.map((row) => (
          <div
            key={row.key}
            className="flex flex-col gap-1 border-rule border-b py-3"
          >
            <div className="flex items-start justify-between gap-2.5">
              <TextBone text="font-bold text-base" className={row.name} />
              <Bone className="h-[22px] w-11 rounded-full" />
            </div>
            <div className="flex items-center justify-between gap-2.5">
              <TextBone text="text-xs" className="w-36" />
              {!row.pending && <Bone className="h-[22px] w-28 rounded" />}
            </div>
          </div>
        ))}
      </div>

      <div className="hidden flex-col text-[13px] md:flex">
        <div
          className={cn(
            tableGrid,
            "border-line border-b-[1.5px] px-2 py-2 text-xs",
          )}
        >
          <TextBone className="w-16" />
          <TextBone className="w-7" />
          <TextBone className="w-7" />
          {[0, 1, 2, 3].map((i) => (
            <TextBone key={i} text="justify-end" className="w-7" />
          ))}
        </div>
        {ROWS.map((row) => (
          <div
            key={row.key}
            className={cn(tableGrid, "border-rule border-b px-2 py-[11px]")}
          >
            <TextBone className={row.name} />
            <TextBone className="w-16" />
            <Bone className="h-[22px] w-11 rounded-full" />
            {[0, 1, 2, 3].map((j) => (
              <TextBone key={j} text="justify-end" className="w-6" />
            ))}
            {row.pending ? (
              <Bone className="ml-2 h-9 w-[114px] rounded-md" />
            ) : (
              <Bone className="ml-2 h-[22px] w-16 rounded" />
            )}
          </div>
        ))}
      </div>
    </PageBody>
  );
}

/** 招待一覧の骨格 */
export function InvitationsSkeleton() {
  return (
    <LoadingRegion subject="招待">
      <InvitationsBody />
    </LoadingRegion>
  );
}

/**
 * 招待の詳細の骨格。InvitationDetailSheet と同じく、一覧の上にパネル
 * （モバイルは全画面、PC は右の 480px）を重ねる。パネルの中は見出し・宛名・
 * 来場する人・お金・下端の操作の順
 */
export function InvitationDetailSkeleton() {
  return (
    // 骨格の領域はフェードで重なりの文脈を作るので、領域ごと下のタブ（z-40）より上に置く
    <LoadingRegion subject="招待の詳細" className="relative z-50">
      <InvitationsBody />
      <div className="fixed inset-0 z-50 bg-ink/40" />
      <div className="fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-ticket shadow-[-1px_0_0_var(--l-rule)] sm:max-w-[480px]">
        <div className="grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 px-[18px] py-2.5 md:flex">
          <TextBone
            text="text-[13px] md:order-3 md:ml-auto"
            className="w-7 md:w-10"
          />
          <TextBone
            text="justify-center text-[15px] md:order-1"
            className="w-8 md:w-36"
          />
          <Bone className="hidden h-[22px] w-11 rounded-full md:order-2 md:block" />
        </div>
        <div className="flex flex-col gap-2 px-[18px] pb-3.5">
          <div className="flex items-start justify-between gap-2.5 md:hidden">
            <TextBone
              text="font-bold text-[19px] leading-snug"
              className="w-40"
            />
            <Bone className="h-[22px] w-11 rounded-full" />
          </div>
          <TextBone text="text-xs" className="w-48" />
          <Bone className="hidden h-9 w-[114px] rounded-md md:block" />
        </div>
        <div className="flex flex-col gap-2 border-rule border-t px-[18px] py-3.5">
          <TextBone text={eyebrowClass} className="w-20" />
          {["w-28", "w-16"].map((w) => (
            <div
              key={w}
              className="flex min-h-10 items-center justify-between gap-2.5 border-rule border-b border-dotted py-1.5 last:border-b-0"
            >
              <TextBone text="text-sm" className={w} />
              <Bone className="h-[22px] w-24 rounded-full" />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2 border-rule border-t px-[18px] py-3.5">
          <div className="flex items-center justify-between">
            <TextBone text={eyebrowClass} className="w-14" />
            <Bone className="h-[22px] w-28 rounded" />
          </div>
          <div className="flex justify-between gap-3 text-xs">
            <TextBone className="w-60" />
            <TextBone className="w-14" />
          </div>
          <div className="flex justify-between gap-3">
            <TextBone className="w-12" />
            <TextBone className="w-20" />
          </div>
          <Bone className="h-11 w-full rounded-md" />
        </div>
        <div className="mt-auto flex flex-col gap-2.5 border-rule border-t px-[18px] pt-3.5 pb-7">
          <div className="flex flex-col gap-2.5 md:flex-row">
            <Bone className="h-11 w-full rounded-md md:hidden" />
            <Bone className="h-11 w-full rounded-md md:w-[160px]" />
            <Bone className="h-11 w-full rounded-md md:w-[104px]" />
          </div>
          <TextBone text="text-xs" className="w-72" />
        </div>
      </div>
    </LoadingRegion>
  );
}
