import {
  PageBody,
  PageHeadSkeleton,
  surfaceClass,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { cn } from "@/lib/utils";

/** ProgramList の並べ替えできる行と同じ列（つまみ・時刻・所要・種別・曲目・出演） */
const rowGrid =
  "grid grid-cols-[22px_52px_minmax(0,1fr)] items-center gap-x-2 md:grid-cols-[22px_60px_64px_76px_minmax(0,1fr)_minmax(0,200px)]";

/** 行ごとの曲名の幅と、モバイルで 2 段目（出演者・所要）を持つか */
const ROWS = [
  { key: "greeting", title: "w-16", sub: false },
  { key: "piece-1", title: "w-32", sub: true },
  { key: "piece-2", title: "w-20", sub: true },
  { key: "intermission", title: "w-16", sub: false },
  { key: "piece-3", title: "w-28", sub: true },
];

/**
 * プログラムの骨格。ProgramView と同じく、見出しの右に「招待状に表示」（PC）と主操作、
 * モバイルは見出しの下に「招待状に表示」の行、その下に当日の順の一覧（PC は列見出し付きの表）と所要の合計
 */
export function ProgramSkeleton() {
  return (
    <LoadingRegion subject="演目">
      <PageBody>
        <PageHeadSkeleton
          eyebrowWidth="w-16"
          titleWidth="w-24 md:w-28"
          action={
            <>
              <span className="hidden items-center gap-2.5 md:flex">
                <TextBone text="text-[13px]" className="w-20" />
                <Bone className="h-[26px] w-11 rounded-full" />
              </span>
              <Bone className="h-9 w-[89px] rounded-md md:h-11 md:w-[106px]" />
            </>
          }
        />
        <div className="flex items-center justify-between md:hidden">
          <TextBone text="text-[13px]" className="w-20" />
          <Bone className="h-[26px] w-11 rounded-full" />
        </div>
        <div
          className={cn(
            surfaceClass,
            "px-3.5 py-1 md:bg-transparent md:p-0 md:text-[13px]",
          )}
        >
          <div
            className={cn(
              rowGrid,
              "hidden border-line border-b-[1.5px] px-2 py-2 text-xs md:grid",
            )}
          >
            <span />
            <TextBone className="w-7" />
            <TextBone className="ml-auto w-7" />
            <TextBone className="w-7" />
            <TextBone className="w-20" />
            <TextBone className="w-7" />
          </div>
          {ROWS.map((row) => (
            <div
              key={row.key}
              className={cn(
                rowGrid,
                "border-rule border-b py-[11px] last:border-b-0 md:px-2 md:last:border-b",
              )}
            >
              <Bone className="h-3 w-2.5 justify-self-center" />
              <TextBone text="text-xs md:text-[13px]" className="w-10" />
              <TextBone text="hidden justify-end md:flex" className="w-8" />
              <Bone className="hidden h-5 w-10 md:block" />
              <span className="flex flex-col">
                <TextBone
                  text="text-base md:text-[13px]"
                  className={row.title}
                />
                {row.sub && (
                  <TextBone text="text-xs md:hidden" className="w-24" />
                )}
              </span>
              <TextBone
                text="hidden md:flex"
                className={row.sub ? "w-16" : "w-0"}
              />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1 text-xs md:flex-row md:justify-between">
          <TextBone className="w-24" />
          <TextBone className="w-72" />
        </div>
      </PageBody>
    </LoadingRegion>
  );
}
