# 手放した観点

単体テストを oracle に置き換えたとき、oracle が見なくなった観点をまとまりごとに書きます。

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
