import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { css } from "@/styled-system/css";
import { GuestInvitationTicket } from "./guest-invitation-ticket";

/** G5 トップの「この端末で開いた招待状」 */
const meta = {
  component: GuestInvitationTicket,
  args: {
    token: "tok_demo",
    summary: {
      state: "loaded",
      eventName: "酒気帯びピアノの会 vol.3",
      startDatetime: "2027-02-13T19:00",
    },
    onDismiss: fn(),
  },
  decorators: [
    (Story) => (
      <div className={css({ w: "334px", bg: "paper", p: "4" })}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GuestInvitationTicket>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {};

/** 下書きの会は日時を出さない */
export const Preparing: Story = {
  args: {
    summary: {
      state: "loaded",
      eventName: "酒気帯びピアノの会 vol.3",
      startDatetime: null,
    },
  },
};

export const Loading: Story = { args: { summary: { state: "loading" } } };

/** 通信エラー・5xx。見出しの既定文言で出し、外すこともできる */
export const Failed: Story = { args: { summary: { state: "failed" } } };

/** 「外す」で onDismiss が呼ばれる */
export const Dismiss: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", { name: "この招待状をトップから外す" }),
    );
    await expect(args.onDismiss).toHaveBeenCalledOnce();
  },
};
