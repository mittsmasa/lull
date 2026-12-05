# 手放した観点

単体テストを oracle に置き換えたときに、どの法則にもしなかった観点を残す。
見出しは置き換えのまとまりごとに分ける。

## まとまり #5 ゲストの招待状画面

置き換えたテスト: `src/lib/invitation-view.test.ts`、`src/app/i/[token]/_components/payment-phase.test.ts`、`src/app/i/[token]/_components/guest-party.test.ts`、`tests/db/routes/invitation-summary.test.ts`。

- **summary API の `Cache-Control` ヘッダー**（`tests/db/routes/invitation-summary.test.ts` の「キャッシュさせない」）。`private, no-store` の文字列は法則にしない。名前や日時の変更、無効化をすぐ反映させる目的は、ルートのコメントにだけ残る。この行を消す変異は、DB の gap check に gap として残る。
