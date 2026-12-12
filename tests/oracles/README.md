# 手放した観点

単体テストや DB テストを oracle に置き換えたときに、どの法則も見ていない観点と、残った gap の理由を書く。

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

## 招待一覧の管理

対象: `src/lib/invitation-admin.ts`（oracle: `invitation-admin.oracle.test.ts`）。削除したテスト: `src/lib/invitation-admin.test.ts`（22 件）。

- `invitationQueryString` が出す文字列の項目の並び順（filter、issuer、q の順）。L3 は、文字列に出る項目の集合と、読み直して同じクエリに戻ることだけを見る
- `invitationQueryString` の符号化の具体的な形（日本語を `%E5%B1%B1…` にし、空白を `+` にする）。読み直して同じ値に戻れば、どの形でも受け入れる

## 読み取りの集計とホーム

対象は `src/lib/queries/{events,members,programs,invitations}.ts` と `src/lib/event-home.ts` です。oracle は `queries.oracle.db.test.ts`（法則 R1〜R5）と `event-home.oracle.test.ts`（法則 H1〜H4）です。

- 開始日時が同じ会どうしの並び（getEventsByUserId）と、sortOrder が同じ曲どうしの並び（getProgramsByEventId）は見ません。どちらも法則で「順は問わない」と決めました
- 最近の回答（selectRecentReplies）で、回答日時が同じ招待が limit の境目にあるとき、どれが残るかは見ません。法則でどれが残ってもよいと決めました
- メンバー・招待・出演者招待・出演者の一覧の並びは見ません。法則で順を問わないと決めました
- ホームの開始日時は `YYYY-MM-DDTHH:mm` の形だけを生成します。形の崩れた日時の表示は、書式の関数（`src/lib/format.ts`）の受け持ちとして見ません
- React の `cache` による同じリクエスト内の使い回しは見ません。テストの環境では `cache` が使い回さないためです
- getPaymentSummary は本番から呼ばれていなかったので、関数ごと消しました（テストも消しました）
- 読む列を絞る指定（drizzle の `columns`）は見ません。外すと読む列が増えるだけで、返り値は変わらないためです。読む列の量は性能の要件で、返り値を比べる oracle では観測できません。gap check ではこの種類の gap として出続けます。法則にするかどうかはメンテナの判断を待っています
- getEventStats で会の行が無いときの料金の既定値（`fees ?? {...}`）は見ません。会が無ければ招待の行も 0 件なので、既定値が何であっても返り値は変わらないためです
- getConsumedSeats に transaction を渡す経路は、tx の中で出席の招待を 1 件（同伴者 1 人）書いて数えるところまでを見ます。並行する別の transaction どうしで残席がどう決まるか（同時に回答したとき）は見ません

## 回答と請求の下限

oracle: `respond.oracle.db.test.ts`（法則 R1〜R5）。置き換えたテスト: `tests/db/actions/respond-invitation.test.ts`、`tests/db/actions/respond-invitation-payment.test.ts`。

- 回答の通知メールの中身（請求額・支払済みの表示・懇親会の案内）は見ない。元のテストも見ていなかった
- 同時に押されたとき（座席の取り合いや、二重送信）は見ない。座席の判定式は `seats.oracle.db.test.ts` の Z1 が持つ
- 回答後に更新するキャッシュの先（`revalidatePath`）は見ない
- Stripe のセッションを失効できなかったときに `console.error` へ残すことは約束にしていない。oracle はログが 1 回までであることだけを見る
- 入力の誤りが重なるとき、どのキーを返すかは決めていない。oracle は誤りのあるキーの空でない部分集合を許す（同伴者が 5 人以上だと、欠席のチェックが走らず `companions` だけが返る）
- 料金の組み合わせは参加費 0/500 円、懇親会費 0/1,000 円、受領は 0〜2 行、回答は 1 履歴 3 回までに絞った

## まとまり #9 書式・文面・小物

Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05。

### メールの文言

招待への回答のメールと、お支払い完了のメールの文の文言は見ない。対象はリード文、支払い案内、招待状の案内、締めの 4 つ。oracle（`invitation-response-mail` / `payment-completed-mail`）は、種類が分かれることと、本文の欄の並びを見る。

種類の入れ違いを見分けるため、回答のメールでは種類ごとに約束する目印の語だけを見る（2026-12-06 に法則を広げた）。件名と本文の出欠の言葉（出席・欠席）がそろい「辞退」が出ないこと、回答済みのリード文に「更新」と書くこと、支払い案内が入金済みなら「確認済み」、事前払いなら「オンラインで支払う」の導線、それ以外なら「当日」を書くこと。文の残りは見ない。

宛名（ゲストの名前）と招待状の URL を本文に載せることも、法則にしていない。

### 帯の文字サイズの選び方（`bandTitleSizes`）

`band-title.test.ts` を消した。見ていたのは次の 4 つ。

- 短い英字の名前を最大の大きさで 1 行に置く
- 和文の名前を 2 行に収まる大きさまで下げる
- 極端に長い名前を下限の大きさで折り返す
- 低い帯で上限を下げる

どれも見た目の調整で、約束として法則にする根拠が無い。

### スプラッシュを出す条件（`shouldShowSplash`、`SPLASH_GATE_SCRIPT`）

`splash-gate.test.ts` を消した。見ていたのは次の 2 つ。

- 出す条件: ホーム画面からの起動で、そのセッションで初めて、reduced-motion でないとき
- `<head>` スクリプトが html に印を付ける条件（`navigator.standalone` を含む）

どちらも見た目の入り口の演出で、約束として法則にする根拠が無い。ただし、`SPLASH_GATE_SCRIPT` は `shouldShowSplash.toString()` を埋め込み、全体を空の `catch` で包んでいる。`shouldShowSplash` が外の import に頼るように変わると、スクリプトは例外を握りつぶし、スプラッシュが黙って出なくなる。これを見るテストはもう無い。

### 見つけたが後回しにしたもの（limit に書いた）

- ゼロ幅スペース（U+200B）だけの表示名を受け付ける（trim が落とさない）
- 会の名前の U+2028・VT・FF が件名に残る（CR/LF/Tab だけを空白にしている）
- 件名の前置きが、回答のメールは `[Lull] 「`、お支払い完了のメールは `[Lull]「` で揃っていない
- -0 円が「-0 円」になる

oracle は watch（`pnpm test`）では走らず、`pnpm test:oracles` と CI だけで走る。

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

## 来場の記録

`tests/db/actions/checkin.test.ts` を消し、`checkin.oracle.db.test.ts`（法則 R1〜R5）に置き換えた。

- 照会・記録・取り消しのエラー文（見出しの文言）。コードと、照会の氏名・招待者は R3・R4 が見る
- 一括記録のトランザクション（途中で失敗したら本人も同伴者も戻る）
- 同時の記録・二重押し（直列の履歴だけを見る）
- 来場フラグが立っていて時刻が null の記録（アプリの書き込みはいつも両方をそろえる）
- 記録を変えずに通った操作（記録済みの人の記録・未記録の人の取り消し・全員記録済みの一括記録）が再検証するかどうか

## 権限と段階のガード

置き換えたテスト: `tests/db/actions/events.test.ts`・`members.test.ts`・`programs.test.ts`・`join.test.ts`・`invitations.test.ts`、`src/lib/event-status.test.ts`。どれも残していない。`invitations.test.ts` の `markInvitationPaid` / `unmarkInvitationPaid` は receipts oracle（まとまり #2）が持つ。法則は `guards.oracle.db.test.ts`（G1〜G4）、`event-form.oracle.db.test.ts`（V1）、`programs.oracle.db.test.ts`（P1・P2）、`event-status.oracle.test.ts`（S1）が持つ。

- **エラー文の中身**: 断ったときの文言（「権限がありません」、開場のエラーに開演時刻を添える、Stripe の最低金額の文）は見ない。V1 は、エラーの入った欄の名前と、断ったかどうかだけを見る
- **招待の token の形**: 出演者招待・ゲスト招待が token 付きで作られることは、G4 が「招待が 1 件増える」として見る。token の長さや文字種は見ない
- **トランザクション**: 演目の曲と出演者の入れ替えが途中で失敗したときに巻き戻ることは見ない。失敗を起こす手段を履歴に入れていない
- **座席**: 出席の無効化や欠席への変更で席が空くこと、代理変更で席の消費が増えることは、seats oracle が見る（G4 は招待の状態と同伴者の数までを見て、席の数は見ない）
- **表示名の長さと前後の空白**: G1 は空か空白だけの表示名を断ることを見る。50 文字を超える名前を断ること、前後の空白を削って保存することは見ない
- **フォームの一部だけの送信**: 画面は全部の欄を送るので、V1 は全部の欄を埋めたフォームだけを生成する。編集で名前や会場を空欄にした送信、開催日だけの送信（開場日時が古い日付のまま残る）は作らない

### 残った gap（会、招待、メンバー、役割を絞る条件）

会、招待、メンバー、役割を絞る条件を消しても気づかれない変異は、本番コードを変えずに次の 8 件を残す。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-12。

| gap                                                                   | 件数 | 理由                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `removeMember` の DELETE と `updateProgram` の UPDATE の `eventId`    | 2    | 直前に、同じ id と会で行を探し、無ければ断っている。id は主キーなので、書き込みの条件から会を外しても対象は同じ行になる。書き込みだけを読んでも会で絞るとわかるように、本番の条件は消さない |
| `checkProgramPermission` の、主催者でも出演者でもない役割を断る分岐   | 1    | 役割の型は `organizer` と `performer` の 2 つだけで、今は起きない。役割を足したときに、許可なしで通さないための分岐として残す                                                               |
| `createProgram` の、末尾の番号を調べる検索の `eventId`                | 1    | 消すと、ほかの会の番号の続きから振る。番号は飛ぶが、並びは変わらない。programs の oracle の法則 P1 は、番号の値を問わない                                                                   |
| `acceptPerformerInvitation` の `role: "performer"`                    | 1    | `event_members.role` の既定値も `performer` なので、書かなくても同じ行になる                                                                                                                |
| `i/[token]/_actions.ts` の `createCheckoutSession` の、招待を探す検索 | 3    | 結果は `revalidatePath` に渡す会の id にだけ使う。checkout の oracle は再検証を見ない。見るには「受領を記録したら、その会の画面を再検証する」という法則が要る（未承認）                     |
