# 手放した観点

単体テストを oracle に置き換えたとき、どの oracle の法則にも入れずに手放した観点を、まとまりごとに記録する。oracle は watch（`pnpm test`）では走らず、`pnpm test:oracles` と CI だけで走る。

## 回答と請求の下限

oracle: `respond.oracle.db.test.ts`（法則 R1〜R5）。置き換えたテスト: `tests/db/actions/respond-invitation.test.ts`、`tests/db/actions/respond-invitation-payment.test.ts`。

- 回答の通知メールの中身（請求額・支払済みの表示・懇親会の案内）は見ない。元のテストも見ていなかった
- 同時に押されたとき（座席の取り合いや、二重送信）は見ない。座席の判定式は `seats.oracle.db.test.ts` の Z1 が持つ
- 回答後に更新するキャッシュの先（`revalidatePath`）は見ない
- Stripe のセッションを失効できなかったときに `console.error` へ残すことは約束にしていない。oracle はログが 1 回までであることだけを見る
- 入力の誤りが重なるとき、どのキーを返すかは決めていない。oracle は誤りのあるキーの空でない部分集合を許す（同伴者が 5 人以上だと、欠席のチェックが走らず `companions` だけが返る）
- 料金の組み合わせは参加費 0/500 円、懇親会費 0/1,000 円、受領は 0〜2 行、回答は 1 履歴 3 回までに絞った
