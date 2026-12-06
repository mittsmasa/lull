# 手放した観点

単体テストを oracle に置き換えたときに、どの法則も見ていない観点と、残った gap の理由を書く。

## 受付とお金の残り

置き換えたテスト: `src/lib/reception.test.ts`、`src/lib/payment.test.ts`、`src/lib/event-stats.test.ts`、`reception/_components/poll-payment.test.ts`。

### 手放した観点

- 打ち切ったあとに `pollUntilPaid` を呼び直せること。関数は呼び出しの外に状態を持たず、oracle は履歴ごとに新しく呼ぶので、呼び直しの独立性は間接にしか見ていない
- `calcShortfall` の負の値（過受領の額）そのもの。`calcDue` の `max(0, …)` を通した値だけを法則 L5 が見る。`calcShortfall` を直接使う呼び出し元は無い
- 名前の無いゲストを「名前未登録」で検索して当てること。今の実装は当たらない。決めていない問いとして R1 の限界に書いた
- 中断のあとに失敗した確認を `onError` に渡すこと。今の実装は渡す。決めていない問いとして Q2・Q3 の限界に書いた
- カメラの `SecurityError` の分類。今の実装は `failed` にする。決めていない問いとして T2 の限界に書いた

### 残った gap

| gap                                                                              | 件数 | 理由                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `receptionErrorCopy` の各理由の `title`                                          | 15   | `payErrorHint` が表を動的に引くので表全体が持ち物に入るが、法則 T5 が見るのは 2 行目（`hint`）だけ。`title` を使う `receptionError` はどの oracle も持たない。「どの理由にも空でない 1 行目と 2 行目がある」という法則が要る（未承認） |
| `networkErrorCopy` の `lookup`・`checkIn`・`undo`・`receive` と `checkout.title` | 13   | 同じく、`payErrorHint` が読むのは `checkout.hint` だけ。ほかの行は受付の画面が使い、法則が無い                                                                                                                                         |
| `pollUntilPaid` の `clearTimeout`・`removeEventListener`・`once: true`           | 4    | 中断や待ちの終わりにタイマーとリスナーを残さないことを言う法則が無い。残っても決着は変わらないので Q1〜Q3 からは見えない。「決着したあと、タイマーも中断のリスナーも残さない」という法則が要る（未承認）                               |
| `selectDeviceCheckIns` の `!item` と `?.`                                        | 3    | 一覧の取り直しで招待や同伴者が消える経路（`setRoster(serverRoster)`）が、法則 C3 の挙げる操作に入っていない。C3 に「一覧の取り直し」を足す変更が要る（未承認）                                                                         |
| `checkInLabel` の `names.length === 0`                                           | 2    | 呼び出し元は空の配列を渡さない（記録に残る人は 1 人以上）。空のときの値を法則に足すか、分岐を消すかは決めていない                                                                                                                      |
| `failScanGate` の `at: now`                                                      | 1    | 受付の照会の oracle（reception-scan）の持ち物。このグループの範囲外                                                                                                                                                                    |

`src/lib/deferred-delete.ts` の 4 件（`changed()` 2 件、`!pending.has(id)`、`toastId !== null`）は、このグループの oracle を外しても出る。deferred-delete の oracle の持ち物で、このグループの範囲外。

## まとまり #5 ゲストの招待状画面

置き換えたテスト: `src/lib/invitation-view.test.ts`、`src/app/i/[token]/_components/payment-phase.test.ts`、`src/app/i/[token]/_components/guest-party.test.ts`、`tests/db/routes/invitation-summary.test.ts`。

### 手放した観点

なし。要約 API の `Cache-Control` ヘッダーは法則 S2（`invitation-summary.oracle.db.test.ts`）が見る。

### 残った gap

DB を通さない側（`invitation-view.ts`・`payment-phase.ts`・`guest-party.ts`）の gap は 0。DB の gap check に次の 3 件が残る。

| gap                                                    | 件数 | 理由                                                                                                                              |
| ------------------------------------------------------ | ---- | --------------------------------------------------------------------------------------------------------------------------------- |
| `routes/invitations.ts` の `remainingSeats: null`      | 1    | 消すと型エラーになる変異。要約 API は残席で応答を変えない（「無効」と「準備中」は残席に関係しない）ので、どの履歴でも区別できない |
| `getInvitationSummaryByToken` の 2 つの `columns` 指定 | 2    | 消すと全列を読むが、応答は変わらない。「要約は必要な列だけを読む」という法則が要る（未承認）                                      |

oracle は watch（`pnpm test`）では走らず、`pnpm test:oracles` と CI だけで走る。
