import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SignInButton } from "./sign-in-button";

const meta = {
  component: SignInButton,
  decorators: [
    (Story) => (
      <div className="w-[334px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SignInButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** 招待状の券がある画面（G5）では副ボタン */
export const Secondary: Story = { args: { variant: "outline" } };
