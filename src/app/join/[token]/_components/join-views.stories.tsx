import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { JoinFormView, type JoinFormViewProps } from "./join-form-view";
import { JoinBand, JoinShell, JoinUnavailable } from "./join-parts";

/** P1 出演者の参加（P1-signedout / P1-states） */
const meta = {
  title: "Join/P1",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const EVENT_NAME = "酒気帯びピアノの会 vol.3";
const LONG_EVENT_NAME =
  "第十二回 春の訪れを祝う ピアノとヴァイオリンと歌のための ちいさな発表会 〜みんなで奏でる午後〜";

const baseForm: JoinFormViewProps = {
  signedIn: false,
  event: {
    startDatetime: "2027-02-13T19:00",
    openDatetime: "2027-02-13T18:30",
    venue: "喫茶と酒 ふくろう",
    address: "東京都杉並区西荻北 3-1-2",
  },
  displayName: "中村 陽菜",
  onDisplayNameChange: fn(),
  onSubmit: fn(),
  status: "idle",
};

function Form({
  eventName = EVENT_NAME,
  ...props
}: Partial<JoinFormViewProps> & { eventName?: string }) {
  const p = { ...baseForm, ...props };
  return (
    <JoinShell>
      <JoinBand
        variant={p.signedIn ? "short" : "tall"}
        eyebrow="出演者としての招待"
        eventName={eventName}
      />
      <JoinFormView {...p} />
    </JoinShell>
  );
}

export const SignedOut: Story = { render: () => <Form /> };

export const SignedOutLongName: Story = {
  render: () => (
    <Form
      eventName={LONG_EVENT_NAME}
      event={{ ...baseForm.event, openDatetime: null, address: null }}
    />
  ),
};

export const SignedIn: Story = {
  render: () => <Form signedIn email="nakamura.h@example.jp" />,
};

export const Joining: Story = {
  render: () => (
    <Form signedIn email="nakamura.h@example.jp" status="joining" />
  ),
};

export const Failed: Story = {
  render: () => (
    <Form
      signedIn
      email="nakamura.h@example.jp"
      status="failed"
      failure="通信できませんでした。電波のよい場所で、もう一度参加してください。"
    />
  ),
};

export const NameMissing: Story = {
  render: () => <Form displayName="" nameError="表示名を入力してください。" />,
};

export const Used: Story = {
  render: () => (
    <JoinShell>
      <JoinUnavailable
        tab="Already used"
        title="この招待リンクはすでに使われています"
      >
        招待リンクは 1 人につき 1
        本です。参加したい場合は、主催者に新しいリンクを頼んでください。
      </JoinUnavailable>
    </JoinShell>
  ),
};

export const Expired: Story = {
  render: () => (
    <JoinShell>
      <JoinBand variant="closed" eyebrow="CLOSED" eventName={EVENT_NAME} />
      <JoinUnavailable title="この招待リンクは期限切れです" afterBand>
        発表会は 2027年2月13日 に終わりました。
      </JoinUnavailable>
    </JoinShell>
  ),
};
