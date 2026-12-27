import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from "storybook/test";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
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
      <div className={css({ maxW: "960px", bg: "paper", p: "4" })}>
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

const titlesOf = (list: HTMLElement) =>
  within(list)
    .getAllByRole("button", { name: /を並べ替える/ })
    .map((handle) =>
      handle.getAttribute("aria-label")?.split("」")[0].slice(1),
    );

const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

/** つまみを押さえて、対象の行の中央まで少しずつ動かす。離すのは呼び出し側 */
const dragOnto = async (handle: HTMLElement, target: HTMLElement) => {
  const from = handle.getBoundingClientRect();
  const clientX = from.left + from.width / 2;
  const startY = from.top + from.height / 2;
  const to = target.getBoundingClientRect();
  const endY = to.top + to.height / 2;
  const at = (clientY: number, buttons = 1) => ({
    clientX,
    clientY,
    buttons,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
  });
  fireEvent.pointerDown(handle, at(startY));
  await nextFrame();
  for (let step = 1; step <= 12; step += 1) {
    fireEvent.pointerMove(handle, at(startY + ((endY - startY) * step) / 12));
    await nextFrame();
  }
  return at(endY, 0);
};

/** 並べ替えの操作。保存は離したときに 1 回だけ */
export const DragReorders: Story = {
  args: { programs, allPrograms: programs },
  parameters: { vrt: { skip: true } },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole("list");
    const rows = within(list).getAllByRole("listitem");
    const [handle] = within(list).getAllByRole("button", {
      name: /ごあいさつ.*を並べ替える/,
    });
    const end = await dragOnto(handle, rows[1]);
    await waitFor(() =>
      expect(titlesOf(list).slice(0, 2)).toEqual([
        "子犬のワルツ",
        "ごあいさつ",
      ]),
    );
    await expect(args.onReorder).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, end);
    await waitFor(() => expect(args.onReorder).toHaveBeenCalledOnce());
    await expect(args.onReorder).toHaveBeenCalledWith(["p2", "p1", "p3", "p4"]);
  },
};

export const ArrowKeysReorder: Story = {
  args: { programs, allPrograms: programs },
  parameters: { vrt: { skip: true } },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole("list");
    const handle = within(list).getByRole("button", {
      name: /ごあいさつ.*を並べ替える/,
    });
    handle.focus();
    // 先頭では上に動かない
    await userEvent.keyboard("{ArrowUp}");
    await expect(args.onReorder).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}");
    await expect(titlesOf(list)[1]).toBe("ごあいさつ");
    await expect(args.onReorder).toHaveBeenCalledWith(["p2", "p1", "p3", "p4"]);
    await expect(handle).toHaveFocus();
  },
};

/** 電話の着信などで中断されたら、元の並びに戻して保存しない */
export const CancelledDragRestores: Story = {
  args: { programs, allPrograms: programs },
  parameters: { vrt: { skip: true } },
  play: async ({ canvasElement, args }) => {
    const list = within(canvasElement).getByRole("list");
    const before = titlesOf(list);
    const handle = within(list).getByRole("button", {
      name: /ごあいさつ.*を並べ替える/,
    });
    const end = await dragOnto(
      handle,
      within(list).getAllByRole("listitem")[2],
    );
    await waitFor(() => expect(titlesOf(list)).not.toEqual(before));
    fireEvent.pointerCancel(handle, end);
    await waitFor(() => expect(titlesOf(list)).toEqual(before));
    await expect(args.onReorder).not.toHaveBeenCalled();
  },
};
