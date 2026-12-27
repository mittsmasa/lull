import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { css } from "@/styled-system/css";
import { SideNav, TabBar, TopBar } from "./event-nav";
import type { EventNavData } from "./event-nav-data";

/** イベント内の枠（PC のサイドバー・モバイルの上部バーと下部タブ）。段階で押せないタブ */
const meta = {
  title: "Manage/EventNav",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const nav: EventNavData = {
  eventId: "evt-1",
  name: "酒気帯びピアノの会 vol.3",
  status: "draft",
  startDatetime: "2027-02-13T19:00",
  role: "organizer",
  counts: { program: 6, performers: 5, invitations: 0 },
};

const longName =
  "第十二回 ふくろう音楽教室 生徒と講師による冬のピアノとヴァイオリンの合同発表会 〜ともに奏でる午後のひととき〜";

export const SideNavDraft: Story = {
  render: () => (
    <div className={css({ h: "640px", w: "232px", bg: "paper" })}>
      <SideNav nav={nav} />
    </div>
  ),
};

export const SideNavOngoingLongNamePerformer: Story = {
  render: () => (
    <div className={css({ h: "640px", w: "232px", bg: "paper" })}>
      <SideNav
        nav={{ ...nav, status: "ongoing", name: longName, role: "performer" }}
      />
    </div>
  ),
};

export const MobileDraft: Story = {
  render: () => (
    <div
      className={css({
        position: "relative",
        h: "640px",
        maxW: "390px",
        bg: "paper",
      })}
    >
      <TopBar nav={nav} />
      <TabBar nav={nav} />
    </div>
  ),
};

export const MobileLongNamePublished: Story = {
  render: () => (
    <div
      className={css({
        position: "relative",
        h: "640px",
        maxW: "390px",
        bg: "paper",
      })}
    >
      <TopBar nav={{ ...nav, status: "published", name: longName }} />
      <TabBar nav={{ ...nav, status: "published" }} />
    </div>
  ),
};
