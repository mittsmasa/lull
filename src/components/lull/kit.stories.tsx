import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, within } from "storybook/test";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { css } from "@/styled-system/css";
import { EmptyState } from "./empty-state";
import { HandArt } from "./hand-art";
import { Meter } from "./meter";
import { FieldError, Notice } from "./notice";
import { Bone, LoadingRegion } from "./skeleton";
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
    <div
      className={css({
        display: "flex",
        w: "390px",
        flexDirection: "column",
        gap: "6",
      })}
    >
      <div
        className={css({
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: "1.5",
          bg: "wine",
          px: "6",
          pt: "8",
          pb: "16",
          color: "ticket",
        })}
      >
        <span
          className={css({
            textStyle: "num",
            fontSize: "11px",
            letterSpacing: "0.08em",
          })}
        >
          2027.02.13 SAT
        </span>
        <span
          className={css({
            fontWeight: "bold",
            fontSize: "28px",
            lineHeight: "1.25",
          })}
        >
          酒気帯びピアノの会 vol.3
        </span>
        <HandArt
          art="cheers"
          foam
          width={80}
          strokeWidth={2}
          css={css.raw({ position: "absolute", top: "3.5", right: "2.5" })}
        />
      </div>
      <div className={css({ mt: "-14", px: "5" })}>
        <Ticket tilt raised>
          <div
            className={css({
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gapX: "3",
              gapY: "2.5",
              px: "4",
              py: "3.5",
            })}
          >
            <TicketField label="Guest">山田 太郎 ほか 2 名</TicketField>
            <TicketField label="Open / Start">
              <span className={css({ textStyle: "num" })}>18:30 / 19:00</span>
            </TicketField>
            <TicketField
              label="Place"
              css={css.raw({ gridColumn: "span 2 / span 2" })}
            >
              喫茶と酒 ふくろう
            </TicketField>
          </div>
          <TicketCut />
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "3.5",
              px: "4",
              py: "3.5",
            })}
          >
            <span
              className={css({
                textStyle: "cond",
                fontSize: "40px",
                color: "wine",
              })}
            >
              Admit 3
            </span>
            <span className={css({ fontSize: "13px", color: "ink2" })}>
              当日、受付でお見せください
            </span>
          </div>
        </Ticket>
      </div>
      <div className={css({ display: "flex", flexWrap: "wrap", gap: "2" })}>
        <Badge variant="yes">Guest</Badge>
        <Badge variant="wait">Refill time</Badge>
        <Badge variant="no">Closed</Badge>
      </div>
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "2" })}
      >
        <Button size="tall">カードで支払う</Button>
        <Button size="tall" variant="outline">
          回答を変更する
        </Button>
        <Button variant="link">地図を開く</Button>
      </div>
      <div className={css({ display: "flex", gap: "4" })}>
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
    <div
      className={css({
        display: "flex",
        w: "480px",
        flexDirection: "column",
        gap: "6",
        bg: "ticket",
        p: "6",
      })}
    >
      <div className={css({ display: "flex", flexWrap: "wrap", gap: "2" })}>
        <Badge variant="yes">出席</Badge>
        <Badge variant="wait">未回答</Badge>
        <Badge variant="no">欠席</Badge>
        <Badge variant="alert">返金待ち</Badge>
        <Badge variant="off">無効</Badge>
      </div>
      <div className={css({ display: "flex", flexWrap: "wrap", gap: "2" })}>
        <Button>開催を始める</Button>
        <Button variant="outline">リンクをコピー</Button>
        <Button variant="quiet">キャンセル</Button>
        <Button variant="destructive">無効にする</Button>
      </div>
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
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
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        })}
      >
        <Label htmlFor="kit-program">招待状にプログラムを表示</Label>
        <Switch id="kit-program" defaultChecked />
      </div>
      <div className={css({ display: "flex", alignItems: "center", gap: "2" })}>
        <Checkbox id="kit-check" defaultChecked />
        <Label htmlFor="kit-check">山田 太郎（本人）</Label>
      </div>
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "1.5",
        })}
      >
        <span className={css({ fontSize: "13px", color: "ink2" })}>
          座席 86 / 120 ・ 残り 34
        </span>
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

/** 入力欄の見本。空の Textarea が 80px の高さを保つことを VRT で見る */
export const Fields: Story = {
  render: () => (
    <div
      className={css({
        display: "flex",
        w: "480px",
        flexDirection: "column",
        gap: "6",
        bg: "ticket",
        p: "6",
      })}
    >
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <Label htmlFor="kit-note">ひとこと</Label>
        <Textarea id="kit-note" placeholder="当日のご連絡など" />
      </div>
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <Label htmlFor="kit-note-filled">プログラムの説明</Label>
        <Textarea
          id="kit-note-filled"
          defaultValue={
            "ショパン：ノクターン 第2番\n弾き終わったら乾杯します。"
          }
        />
      </div>
    </div>
  ),
};

export const DialogOpen: Story = {
  render: () => (
    <Dialog open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>名前の変更</DialogTitle>
          <DialogDescription>
            招待状と受付の一覧に出る名前です。
          </DialogDescription>
        </DialogHeader>
        <Input aria-label="名前" defaultValue="山田 太郎" />
        <DialogFooter>
          <Button variant="quiet">キャンセル</Button>
          <Button>保存する</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
};

/** Dialog と同じく枠線なし・rounded-xl・影で出ることを VRT で見る */
export const AlertDialogOpen: Story = {
  render: () => (
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>招待の削除</AlertDialogTitle>
          <AlertDialogDescription>
            招待状のリンクは使えなくなります。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction>削除する</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ),
};

/** 読み込み中の骨格。管理の一覧と同じ並び（見出しと操作、52px の行） */
export const Loading: Story = {
  render: () => (
    <div className={css({ w: "390px", bg: "paper", py: "3" })}>
      <LoadingRegion
        subject="招待"
        css={css.raw({
          display: "flex",
          flexDirection: "column",
          gap: "3",
          px: "18px",
        })}
      >
        <div
          className={css({
            display: "flex",
            minH: "12",
            alignItems: "center",
            justifyContent: "space-between",
          })}
        >
          <Bone css={css.raw({ h: "6", w: "28" })} />
          <Bone css={css.raw({ h: "9", w: "28", borderRadius: "md" })} />
        </div>
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            borderRadius: "10px",
            bg: "ticket",
            px: "3.5",
            py: "1",
          })}
        >
          {[
            { key: "a", w: css.raw({ w: "50%" }) },
            { key: "b", w: css.raw({ w: "66.6667%" }) },
            { key: "c", w: css.raw({ w: "41.6667%" }) },
          ].map(({ key, w }) => (
            <span
              key={key}
              className={css({
                display: "flex",
                minH: "52px",
                alignItems: "center",
                borderColor: "rule",
                borderBottomWidth: "1px",
                borderStyle: "dotted",
                _last: { borderBottomWidth: "0" },
              })}
            >
              <Bone css={w} />
            </span>
          ))}
        </div>
      </LoadingRegion>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole("status");
    await expect(status).toHaveAttribute("aria-busy", "true");
    await expect(status).toHaveTextContent("招待を読み込んでいます");
  },
};
