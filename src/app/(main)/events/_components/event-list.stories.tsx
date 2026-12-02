import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { EventList, type EventListItem } from "./event-list";

/** M1 イベント一覧（カードの段階ごとの数字・Upcoming / Past・0 件） */
const meta = {
  title: "Manage/M1 EventList",
  component: EventList,
  parameters: { layout: "padded" },
} satisfies Meta<typeof EventList>;

export default meta;
type Story = StoryObj<typeof meta>;

const base: Omit<EventListItem, "id" | "name" | "status" | "role"> = {
  startDatetime: "2027-02-13T19:00",
  totalSeats: 40,
  programCount: 4,
  attendeeCount: 28,
  checkedInCount: 0,
};

const events: EventListItem[] = [
  {
    ...base,
    id: "e1",
    name: "酒気帯びピアノの会 vol.3",
    status: "published",
    role: "organizer",
  },
  {
    ...base,
    id: "e2",
    name: "ピアノサークル 春のミニコンサート",
    status: "draft",
    role: "performer",
    startDatetime: "2027-04-18T13:00",
  },
  {
    ...base,
    id: "e3",
    name: "夏のおさらい会",
    status: "finished",
    role: "organizer",
    startDatetime: "2026-08-10T14:00",
    checkedInCount: 26,
  },
];

export const Default: Story = { args: { events } };

export const Empty: Story = { args: { events: [] } };

export const LongNameAndUnlimitedSeats: Story = {
  args: {
    events: [
      {
        ...base,
        id: "e4",
        name: "第十二回 ふくろう音楽教室 生徒と講師による冬のピアノとヴァイオリンの合同発表会 〜ともに奏でる午後のひととき〜",
        status: "published",
        role: "performer",
        totalSeats: null,
      },
      {
        ...base,
        id: "e5",
        name: "秋の弦楽アンサンブル 発表会",
        status: "ongoing",
        role: "organizer",
        attendeeCount: 10,
        checkedInCount: 7,
      },
    ],
  },
};
