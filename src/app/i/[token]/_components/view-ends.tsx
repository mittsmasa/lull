import { HandArt } from "@/components/lull/hand-art";
import { Notice } from "@/components/lull/notice";
import { formatInviteDate } from "@/lib/format";
import { InviteBand, InviteTab } from "./invite-parts";

/**
 * G1-ends: 中身を出さない状態。どれも「何が起きているか / なぜか / 次に何ができるか」の型。
 * イベント名は分かる範囲で出し、別の招待状と取り違えていないか確かめられるようにする
 */

type EndsEvent = { name: string; startDatetime: string };

function EndsBody({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 px-[22px] pt-6 lg:max-w-[560px] lg:px-16 lg:pt-14">
      {children}
    </div>
  );
}

function EndsTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="font-bold text-lg lg:text-xl">{children}</h2>;
}

/** 下書き: 公開されれば同じ URL で回答できる */
export function PreparingView({ event }: { event: EndsEvent }) {
  return (
    <>
      <InviteBand
        height="short"
        scale="small"
        eyebrow="COMING SOON"
        title={event.name}
        art={false}
      />
      <EndsBody>
        <HandArt art="moon" stars tone="wine" width={88} />
        <EndsTitle>招待状を準備しています</EndsTitle>
        <p className="text-[13px] text-ink2">
          公開されると、この URL
          のまま出欠を回答できるようになります。少し時間をおいて開き直してください。
        </p>
      </EndsBody>
    </>
  );
}

/** 終了 × 未回答・欠席 */
export function ExpiredView({ event }: { event: EndsEvent }) {
  return (
    <>
      <InviteBand
        height="short"
        scale="small"
        eyebrow="CLOSED"
        title={event.name}
        art={false}
      />
      <EndsBody>
        <HandArt art="moon" size="large" tone="wine" width={104} />
        <EndsTitle>招待リンクの期限が切れました</EndsTitle>
        <p className="text-[13px] text-ink2">
          この発表会は {formatInviteDate(event.startDatetime, "ja")}{" "}
          に終わりました。
        </p>
      </EndsBody>
    </>
  );
}

/** 無効化 × 出席（通常は起きない）。回答・入場パス・支払いは出さない（K3） */
export function RestrictedView({ event }: { event: EndsEvent }) {
  return (
    <>
      <InviteBand
        height="short"
        scale="small"
        eyebrow={formatInviteDate(event.startDatetime, "padded")}
        title={event.name}
        art={false}
      />
      <EndsBody>
        <Notice title="この招待は主催者により変更が制限されています">
          回答の変更と支払いはできません。詳しくは主催者にお問い合わせください。
        </Notice>
      </EndsBody>
    </>
  );
}

/** 帯を出さない状態（無効・見つからない）。会の名前を出せない、または出すべきでない */
function BareNotice({
  tab,
  title,
  children,
}: {
  tab: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-6 pt-14 lg:max-w-[560px] lg:px-16 lg:pt-24">
      <InviteTab tone="mute">{tab}</InviteTab>
      <h1 className="font-bold text-lg lg:text-xl">{title}</h1>
      <p className="text-[13px] text-ink2">{children}</p>
    </div>
  );
}

/** 無効化 × 未回答・欠席 */
export function InvalidView() {
  return (
    <BareNotice tab="Invalid link" title="この招待リンクは無効です">
      このリンクは使えなくなりました。招待してくれた方に確認してください。
    </BareNotice>
  );
}

/** token に当たる招待が無い（リンクの途切れ・打ち間違い） */
export function NotFoundView() {
  return (
    <BareNotice tab="Not found" title="招待状が見つかりません">
      リンクが途中で切れていないか確かめてください。届いたメッセージのリンクを開き直すか、招待してくれた方に確認してください。
    </BareNotice>
  );
}
