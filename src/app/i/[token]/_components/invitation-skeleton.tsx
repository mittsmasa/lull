import { Bone, LoadingRegion, TextBone } from "@/components/lull/skeleton";

/** 帯の上の棒（ワインの地に券の色を薄く） */
const onBand = "bg-ticket/25";

/** パネルの「見出し ・ 値」の 1 行（InviteRow） */
function RowSkeleton({ value }: { value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[13px]">
      <TextBone className="w-10" />
      <TextBone className={value} />
    </div>
  );
}

/**
 * 招待状の読み込み中。いちばん多い回答前（BeforeView）の形にする。
 * 帯（題名は 2 行・PC は 1 行の大きさ）、帯に重なる出欠のパネルと支払いの案内、
 * その下（PC は左）に日時・会場とプログラム。スピナーで埋めない
 */
export function InvitationSkeleton() {
  return (
    <LoadingRegion subject="招待状">
      <div className="flex flex-col gap-1.5 bg-wine px-6 pt-8 pb-[62px] lg:px-16 lg:py-7">
        <TextBone text="text-[11px] lg:text-xs" className={`w-40 ${onBand}`} />
        <div className="flex flex-col font-cond text-[57px] leading-[0.95] lg:text-[72px]">
          <TextBone className={`w-full lg:w-[600px] ${onBand}`} />
          <TextBone text="lg:hidden" className={`w-2/3 ${onBand}`} />
        </div>
        <TextBone
          text="font-bold text-[15px] lg:text-lg"
          className={`w-48 ${onBand}`}
        />
      </div>
      <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-12 lg:px-16 lg:py-10">
        <div className="relative z-[1] -mt-11 flex flex-col gap-4 px-[22px] lg:col-start-2 lg:row-start-1 lg:-mt-20 lg:px-0">
          <div className="flex flex-col gap-3 rounded-lg bg-ticket p-[18px] shadow-[0_2px_0_rgba(43,34,32,0.12)] lg:p-[22px]">
            <div className="flex items-center justify-between gap-3">
              <TextBone
                text="font-bold text-[17px] lg:text-lg"
                className="w-44"
              />
              <Bone className="h-5 w-20 rounded-none" />
            </div>
            <div className="flex flex-col gap-1 lg:hidden">
              <RowSkeleton value="w-52" />
              <RowSkeleton value="w-40" />
            </div>
            <div className="flex flex-col gap-1">
              <RowSkeleton value="w-20" />
              <RowSkeleton value="w-44" />
            </div>
            <Bone className="h-[46px] w-full rounded-md" />
            <div className="flex flex-col text-xs">
              <TextBone className="w-full" />
              <TextBone className="w-1/3 lg:hidden" />
            </div>
          </div>
          <div className="flex flex-col rounded-lg bg-ticket px-3.5 py-3 text-[13px]">
            <TextBone className="w-28" />
            <TextBone className="w-60" />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3.5 px-[22px] pt-5 lg:col-start-1 lg:row-start-1 lg:p-0">
          <div className="hidden flex-wrap gap-x-7 gap-y-3 lg:flex">
            {["date", "open"].map((key) => (
              <div key={key} className="flex flex-col gap-0.5">
                <Bone className="h-5 w-12 rounded-none" />
                <TextBone text="text-base" className="w-28" />
              </div>
            ))}
            <div className="flex basis-full flex-col gap-0.5">
              <Bone className="h-5 w-12 rounded-none" />
              <TextBone text="text-[15px]" className="w-[420px]" />
            </div>
          </div>
          <div className="flex flex-col">
            <Bone className="h-5 w-16 rounded-none lg:hidden" />
            <TextBone
              text="font-cond text-[38px] lg:text-[40px]"
              className="w-36"
            />
            {["w-24", "w-32", "w-20", "w-16"].map((w) => (
              <div
                key={w}
                className="grid grid-cols-[54px_minmax(0,1fr)] items-start gap-3 border-rule border-b-[1.5px] border-dotted py-3 leading-[1.5] last:border-b-0"
              >
                <TextBone text="text-sm" className="w-10" />
                <span className="flex flex-col">
                  <TextBone text="font-bold" className={w} />
                  <TextBone text="text-xs" className="w-24" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}
