# 手放した観点

oracle に置き換えたときに消したテストのうち、どの法則も見ていない観点を、まとまりごとに残す。

## 受領の記録（Stripe と当日）

`receipts.oracle.db.test.ts`（R1〜R3、R7〜R10）と `checkout.oracle.db.test.ts`（R4〜R6）に置き換えた。次の観点は法則に入れず、手放した。

- **警告ログ**: webhook の `async_payment_failed`、請求と食い違う `amount_total`、Stripe API の失敗で出す `console.warn` / `console.error`。driver は走らせる間ログを黙らせ、観測しない
- **未設定の webhook が body をパースしないこと、webhook の応答の本文**: R8 は応答コードだけを見る。`error` の文言や `received: true` は見ない
- **Stripe に渡す引数のうち、額と明細以外**: 説明文、`success_url` / `cancel_url`、`expires_at`、`metadata` の中身。R4 は明細の単価と数量（円の整数値、100 倍しない）だけを見る
- **Stripe のモックの呼び出し回数**: 「失効済みなら expire を呼ばない」「記録済みなら retrieve を呼ばない」は呼び出し回数ではなく、セッションの表と台帳の結果で見る（R5・R1）。結果の変わらない余分な呼び出しは見ない
- **`revalidatePath` の呼び出し**: 画面の再検証は観測しない
- **メール本文の文言と日時**: R7 は宛先・受領額・受領済みの合計・内訳の有無だけを見る。文言は emails のテストが持つ

残したテストはない。

- `tests/db/actions/create-checkout-session.test.ts`「payment_method が onsite でも生成できる」: 履歴の文法に支払い方法（prepaid／onsite）を足し、R4 が持つ
- `tests/db/actions/receive-onsite-payment.test.ts`「lookupInvitationByToken - 支払い情報」: R10（受付の QR 検索）が持つ。来場済みの招待と同伴者の一覧は持たない（チェックインのまとまり）
- `tests/db/actions/shortfall-payment.test.ts`「差額が残っている間も減額方向の変更は受け付けない」: 回答の変更の法則（`respond.oracle.db.test.ts` の R2「請求の下限」、PR #518）に任せた。新しい請求が、いまの請求と受領済みの合計の大きいほうを下回る変更を断る法則で、差額が残る間の減額はその一例
