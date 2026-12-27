import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { createRef } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { Slot } from "./slot";

/** asChild の土台。子 1 つに props を渡す。見た目を持たないので撮らない */
const meta = {
  title: "UI/Slot",
  component: Slot,
  parameters: { vrt: { skip: true } },
} satisfies Meta<typeof Slot>;

export default meta;
type Story = StoryObj<typeof meta>;

const parentClick = fn();
const childClick = fn();
const parentRef = createRef<HTMLElement>();
const childRef = createRef<HTMLButtonElement>();

export const MergesProps: Story = {
  render: () => (
    <Slot
      ref={parentRef}
      className="a"
      style={{ paddingLeft: 3 }}
      onClick={parentClick}
      title="親"
      aria-label="親の名前"
    >
      <button
        ref={childRef}
        type="button"
        className="b"
        style={{ paddingRight: 5 }}
        onClick={childClick}
        title="子"
      >
        押す
      </button>
    </Slot>
  ),
  play: async ({ canvasElement }) => {
    parentClick.mockClear();
    childClick.mockClear();
    const button = within(canvasElement).getByRole("button");
    await expect(button).toHaveClass("a", "b");
    await expect(button).toHaveStyle({ paddingLeft: "3px" });
    await expect(button).toHaveStyle({ paddingRight: "5px" });
    // 同じ props は子が勝ち、親だけの props は子に届く
    await expect(button).toHaveAttribute("title", "子");
    await expect(button).toHaveAttribute("aria-label", "親の名前");
    await expect(parentRef.current).toBe(button);
    await expect(childRef.current).toBe(button);

    await userEvent.click(button);
    await expect(childClick).toHaveBeenCalledOnce();
    await expect(parentClick).toHaveBeenCalledOnce();
    await expect(childClick.mock.invocationCallOrder[0]).toBeLessThan(
      parentClick.mock.invocationCallOrder[0],
    );
  },
};
