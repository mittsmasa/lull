import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { selectJoinBandEyebrow } from "@/lib/join-view";
import { JoinFormView, type JoinFormViewProps } from "./join-form-view";
import {
  JoinBand,
  JoinExpired,
  JoinInvalid,
  JoinShell,
  JoinUsed,
} from "./join-parts";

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
  inviterDisplayName = "森 由紀",
  ...props
}: Partial<JoinFormViewProps> & {
  eventName?: string;
  inviterDisplayName?: string | null;
}) {
  const p = { ...baseForm, ...props };
  return (
    <JoinShell>
      <JoinBand
        variant={p.signedIn ? "short" : "tall"}
        eyebrow={selectJoinBandEyebrow({
          signedIn: p.signedIn,
          inviterDisplayName,
        })}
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

/** 発行者の名前を残す前に発行した招待 */
export const SignedOutWithoutInviter: Story = {
  render: () => <Form inviterDisplayName={null} />,
};

export const SignedIn: Story = {
  render: () => <Form signedIn email="nakamura.h@example.jp" />,
};

export const Joining: Story = {
  render: () => (
    <Form signedIn email="nakamura.h@example.jp" status="joining" />
  ),
};

/** 未ログインで「Google で参加する」を押し、Google へ移る間 */
export const Redirecting: Story = {
  render: () => <Form status="redirecting" />,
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
      <JoinUsed />
    </JoinShell>
  ),
};

export const Expired: Story = {
  render: () => (
    <JoinShell>
      <JoinExpired
        eventName={EVENT_NAME}
        startDatetime={baseForm.event.startDatetime}
      />
    </JoinShell>
  ),
};

export const Invalid: Story = {
  render: () => (
    <JoinShell>
      <JoinInvalid />
    </JoinShell>
  ),
};
