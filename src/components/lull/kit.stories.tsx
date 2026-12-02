import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "./empty-state";
import { HandArt } from "./hand-art";
import { Meter } from "./meter";
import { FieldError, Notice } from "./notice";
import { Ticket, TicketCut, TicketField } from "./ticket";

/** キャンバスの Kit.dc.html と同じ並びの部品の見本 */
const meta = {
  title: "Lull/Kit",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InvitationSide: Story = {
  render: () => (
    <div className="flex w-[390px] flex-col gap-6">
      <div className="relative flex flex-col gap-1.5 bg-wine px-6 pt-8 pb-16 text-ticket">
        <span className="font-num text-[11px] tracking-[0.08em]">
          2027.02.13 SAT
        </span>
        <span className="font-bold text-[28px] leading-tight">
          酒気帯びピアノの会 vol.3
        </span>
        <HandArt
          art="cheers"
          foam
          width={80}
          strokeWidth={2}
          className="absolute top-3.5 right-2.5"
        />
      </div>
      <div className="-mt-14 px-5">
        <Ticket tilt raised>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 px-4 py-3.5">
            <TicketField label="Guest">山田 太郎 ほか 2 名</TicketField>
            <TicketField label="Open / Start">
              <span className="font-num">18:30 / 19:00</span>
            </TicketField>
            <TicketField label="Place" className="col-span-2">
              喫茶と酒 ふくろう
            </TicketField>
          </div>
          <TicketCut />
          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span className="font-cond text-[40px] text-wine">Admit 3</span>
            <span className="text-[13px] text-ink2">
              当日、受付でお見せください
            </span>
          </div>
        </Ticket>
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge variant="yes">Guest</Badge>
        <Badge variant="wait">Refill time</Badge>
        <Badge variant="no">Closed</Badge>
      </div>
      <div className="flex flex-col gap-2">
        <Button size="invite">カードで支払う</Button>
        <Button size="invite" variant="outline">
          回答を変更する
        </Button>
        <Button variant="link">地図を開く</Button>
      </div>
      <div className="flex gap-4">
        <HandArt art="piano" lid pedal tone="wine" width={96} />
        <HandArt art="moon" stars tone="wine" width={96} />
        <HandArt art="moon" size="large" tone="wine" width={120} />
      </div>
      <Notice title="ご請求額が減る変更は、この画面では承れません">
        招待者・主催者へお問い合わせいただくか、当日受付でご相談ください。
      </Notice>
    </div>
  ),
};

export const AppSide: Story = {
  render: () => (
    <div className="flex w-[480px] flex-col gap-6 bg-ticket p-6">
      <div className="flex flex-wrap gap-2">
        <Badge variant="yes">出席</Badge>
        <Badge variant="wait">未回答</Badge>
        <Badge variant="no">欠席</Badge>
        <Badge variant="alert">返金待ち</Badge>
        <Badge variant="off">無効</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button>開催を始める</Button>
        <Button variant="outline">リンクをコピー</Button>
        <Button variant="quiet">キャンセル</Button>
        <Button variant="destructive">無効にする</Button>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="kit-seats">座席数</Label>
        <Input
          id="kit-seats"
          defaultValue="80"
          aria-invalid
          aria-describedby="kit-seats-err"
        />
        <FieldError id="kit-seats-err">
          いまの出席は 86 名です。86
          席以上にするか、空欄（無制限）にしてください。
        </FieldError>
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="kit-program">招待状にプログラムを表示</Label>
        <Switch id="kit-program" defaultChecked />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="kit-check" defaultChecked />
        <Label htmlFor="kit-check">山田 太郎（本人）</Label>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ink2">座席 86 / 120 ・ 残り 34</span>
        <Meter value={86} max={120} label="座席の埋まり" />
      </div>
      <Notice title="この招待は欠席で回答されています">
        主催者が出欠を変更できます。
      </Notice>
      <Notice tone="info">
        終了後は来場の記録だけができます。会費の受領は締めました。
      </Notice>
      <EmptyState
        title="招待はありません。"
        description="ゲストに招待状を届けるには、招待を作ります。"
        action={<Button size="sm">招待を作る</Button>}
      />
    </div>
  ),
};
