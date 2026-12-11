import {
  eyebrowClass,
  PageBody,
  PageHeadSkeleton,
  surfaceClass,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";
import { cn } from "@/lib/utils";

/** 参加済みの行（名前の幅と、操作の骨格を持つか） */
const ON_STAGE = [
  { key: "organizer", name: "w-20", action: false },
  { key: "performer-1", name: "w-16", action: true },
  { key: "performer-2", name: "w-16", action: true },
];

const mobileRow =
  "flex min-h-[52px] items-center justify-between gap-2.5 border-rule border-b border-dotted py-2 last:border-b-0";

/**
 * 出演者の骨格。PerformersView と同じく、モバイルは On stage と Invited の 2 つのまとまり、
 * PC は列見出し付きの表と、その下の「出演者を招く」欄
 */
export function PerformersSkeleton() {
  return (
    <LoadingRegion subject="出演者">
      <PageBody>
        <PageHeadSkeleton
          eyebrowWidth="w-24"
          titleWidth="w-14 md:w-[72px]"
          action={
            <Bone className="h-9 w-[102px] rounded-md md:h-11 md:w-[120px]" />
          }
        />

        <div className="flex flex-col gap-2 md:hidden">
          <TextBone text={eyebrowClass} className="w-24" />
          <div className={cn(surfaceClass, "px-3.5 py-1")}>
            {ON_STAGE.map((row) => (
              <div key={row.key} className={mobileRow}>
                <TextBone className={row.name} />
                <TextBone text="text-[13px]" className="w-16" />
              </div>
            ))}
          </div>
          <TextBone text={cn(eyebrowClass, "mt-1.5")} className="w-14" />
          <div className={cn(surfaceClass, "px-3.5 py-1")}>
            <div className={mobileRow}>
              <TextBone className="w-28" />
              <Bone className="h-9 w-24 rounded-md" />
            </div>
          </div>
        </div>

        <div className="hidden flex-col text-[13px] md:flex">
          <div className="grid grid-cols-[36%_18%_6%_1fr] border-line border-b-[1.5px] px-2 py-2 text-xs">
            <TextBone className="w-7" />
            <TextBone className="w-7" />
            <TextBone className="w-7" />
          </div>
          {[...ON_STAGE, { key: "invited", name: "w-14", action: true }].map(
            (row) => (
              <div
                key={row.key}
                className="grid grid-cols-[36%_18%_6%_1fr] items-center border-rule border-b px-2 py-[11px]"
              >
                <TextBone className={row.name} />
                <TextBone className="w-7" />
                <TextBone text="justify-end" className="w-3" />
                {row.action ? (
                  <Bone className="h-9 w-9 justify-self-end rounded-md" />
                ) : (
                  <TextBone text="justify-end" className="w-16" />
                )}
              </div>
            ),
          )}
        </div>

        <div
          className={cn(
            surfaceClass,
            "hidden w-full max-w-[540px] flex-col gap-2.5 p-4 md:flex",
          )}
        >
          <TextBone text="font-bold text-base" className="w-24" />
          <TextBone text="text-sm" className="w-28" />
          <div className="flex gap-2.5">
            <Bone className="h-11 flex-1 rounded-md" />
            <Bone className="h-11 w-[176px] rounded-md" />
          </div>
          <TextBone text="text-xs" className="w-80" />
        </div>
      </PageBody>
    </LoadingRegion>
  );
}
