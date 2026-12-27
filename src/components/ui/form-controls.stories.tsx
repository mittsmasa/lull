import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { FormField } from "@/app/(main)/_components/form-field";
import { Checkbox } from "./checkbox";
import { Input } from "./input";
import { Label } from "./label";
import { Switch } from "./switch";

/** Checkbox・Switch・Label の操作と、フォームで送られる値。見た目は kit が持つ */
const meta = {
  title: "UI/Form controls",
  parameters: { vrt: { skip: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const onSwitch = fn();

export const SubmittedValues: Story = {
  render: () => (
    <form>
      <Label htmlFor="party">懇親会</Label>
      <Switch id="party" name="party" onCheckedChange={onSwitch} />
      <Label htmlFor="agree">同意</Label>
      <Checkbox id="agree" name="agree" value="yes" defaultChecked />
      <Label htmlFor="locked">変更できない</Label>
      <Switch id="locked" name="locked" disabled />
    </form>
  ),
  play: async ({ canvasElement }) => {
    onSwitch.mockClear();
    const canvas = within(canvasElement);
    const form = canvasElement.querySelector("form");
    if (!form) throw new Error("form が見つかりません");
    const values = () => Object.fromEntries(new FormData(form));
    const party = canvas.getByRole("switch", { name: "懇親会" });
    const agree = canvas.getByRole("checkbox", { name: "同意" });

    await expect(party).not.toBeChecked();
    await expect(values()).toEqual({ agree: "yes" });

    await userEvent.click(party);
    await expect(party).toBeChecked();
    await expect(onSwitch).toHaveBeenLastCalledWith(true);
    await expect(values()).toEqual({ agree: "yes", party: "on" });

    // ラベルを押しても切り替わる
    await userEvent.click(canvas.getByText("懇親会"));
    await expect(party).not.toBeChecked();
    await expect(onSwitch).toHaveBeenLastCalledWith(false);

    // Space は切り替え、Enter は Checkbox では切り替えない
    agree.focus();
    await userEvent.keyboard("{Enter}");
    await expect(agree).toBeChecked();
    await userEvent.keyboard(" ");
    await expect(agree).not.toBeChecked();
    await expect(values()).toEqual({});

    const locked = canvas.getByRole("switch", { name: "変更できない" });
    await expect(locked).toBeDisabled();
    await userEvent.click(canvas.getByText("変更できない"));
    await expect(locked).not.toBeChecked();
  },
};

export const FieldDescriptions: Story = {
  render: () => (
    <FormField id="title" label="名前" hint="補足の文" error="入力してください">
      <Input />
    </FormField>
  ),
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: "名前" });
    await expect(input).toBeInvalid();
    await expect(input).toHaveAccessibleDescription(
      "入力してください 補足の文",
    );
  },
};
