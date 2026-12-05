# 手放した観点

単体テストを oracle に置き換えたときに、どの法則にもせず、テストも残さなかった観点を
書く。見出しは置き換えのまとまりごとに分ける。

## まとまり #5 ゲストの招待状画面

置き換えたテスト: `src/lib/invitation-view.test.ts`、`src/app/i/[token]/_components/payment-phase.test.ts`、`src/app/i/[token]/_components/guest-party.test.ts`、`tests/db/routes/invitation-summary.test.ts`。

手放した観点はない。要約 API の `Cache-Control` ヘッダーは法則にしなかったが、gap として残る振る舞いなので、`tests/db/routes/invitation-summary.test.ts` にそれだけを見るテストを 1 件残した。
