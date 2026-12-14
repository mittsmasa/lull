import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { ProgramList } from "./program-list";

/** M6 プログラムの一覧。モバイルは 3 列、PC は 6 列の表。予定時刻・所要が未定の行は印を付ける */
const meta = {
  title: "Manage/M6 ProgramList",
  component: ProgramList,
  args: {
    selectedId: null,
    draggable: true,
    canModify: true,
    onOpen: fn(),
    onReorder: fn(async () => ({ sent: true as const, result: null })),
  },
  decorators: [
    (Story) => (
      <div className="max-w-[960px] bg-paper p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProgramList>;

export default meta;
type Story = StoryObj<typeof meta>;

const performer = (memberId: string, displayName: string) => ({
  id: `pp-${memberId}`,
  memberId,
  displayName,
});

const programs: ProgramWithPerformers[] = [
  {
    id: "p1",
    sortOrder: 1,
    type: "greeting",
    scheduledTime: "19:00",
    estimatedDuration: 5,
    note: null,
    performers: [],
    pieces: [{ id: "pc1", sortOrder: 1, title: "ごあいさつ", composer: null }],
  },
  {
    id: "p2",
    sortOrder: 2,
    type: "performance",
    scheduledTime: "19:12",
    estimatedDuration: 10,
    note: null,
    performers: [performer("m3", "伊藤 さくら")],
    pieces: [
      {
        id: "pc2",
        sortOrder: 1,
        title: "子犬のワルツ",
        composer: "F. ショパン",
      },
      {
        id: "pc3",
        sortOrder: 2,
        title: "ノクターン 第20番",
        composer: "F. ショパン",
      },
    ],
  },
  {
    id: "p3",
    sortOrder: 3,
    type: "intermission",
    scheduledTime: "19:25",
    estimatedDuration: 15,
    note: null,
    performers: [],
    pieces: [{ id: "pc4", sortOrder: 1, title: "休憩", composer: null }],
  },
  {
    id: "p4",
    sortOrder: 4,
    type: "performance",
    scheduledTime: null,
    estimatedDuration: null,
    note: null,
    performers: [performer("m1", "佐藤 花子"), performer("m2", "高橋 健")],
    pieces: [
      {
        id: "pc5",
        sortOrder: 1,
        title: "ハンガリー舞曲 第5番",
        composer: "J. ブラームス",
      },
    ],
  },
];

export const Default: Story = {
  args: { programs, allPrograms: programs },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // 時刻と所要が未定の行には「未定」の印
    await expect(canvas.getAllByText("未定").length).toBeGreaterThan(0);
    const row = canvas
      .getAllByRole("button")
      .find((button) => button.textContent?.includes("休憩"));
    if (!row) throw new Error("休憩の行が見つかりません");
    await userEvent.click(row);
    await expect(args.onOpen).toHaveBeenCalledWith("p3");
  },
};

export const SingleItem: Story = {
  args: {
    programs: programs.slice(1, 2),
    allPrograms: programs.slice(1, 2),
    draggable: false,
  },
};

export const Selected: Story = {
  args: { programs, allPrograms: programs, selectedId: "p4" },
};

/** 終了後は読むだけ。つまみを出さず、行を押しても開かない */
export const ReadOnly: Story = {
  args: {
    programs,
    allPrograms: programs,
    draggable: false,
    canModify: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryAllByRole("button")).toHaveLength(0);
  },
};
