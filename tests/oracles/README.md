# 手放した観点

例の形のテストを oracle に置き換えたとき、oracle の法則が持たず、テストとしても残さなかった観点を、まとまりごとに書く。観点を戻したくなったら、法則として提案するか、テストを足す。

## 権限と段階のガード

置き換えたテスト: `tests/db/actions/events.test.ts`・`members.test.ts`・`programs.test.ts`・`join.test.ts`・`invitations.test.ts`、`src/lib/event-status.test.ts`。どれも残していない。`invitations.test.ts` の `markInvitationPaid` / `unmarkInvitationPaid` は receipts oracle（まとまり #2）が持つ。法則は `guards.oracle.db.test.ts`（G1〜G4）、`event-form.oracle.db.test.ts`（V1）、`programs.oracle.db.test.ts`（P1・P2）、`event-status.oracle.test.ts`（S1）が持つ。

- **エラー文の中身**: 断ったときの文言（「権限がありません」、開場のエラーに開演時刻を添える、Stripe の最低金額の文）は見ない。V1 は、エラーの入った欄の名前と、断ったかどうかだけを見る
- **招待の token の形**: 出演者招待・ゲスト招待が token 付きで作られることは、G4 が「招待が 1 件増える」として見る。token の長さや文字種は見ない
- **トランザクション**: 演目の曲と出演者の入れ替えが途中で失敗したときに巻き戻ることは見ない。失敗を起こす手段を履歴に入れていない
- **座席**: 出席の無効化や欠席への変更で席が空くこと、代理変更で席の消費が増えることは、seats oracle が見る（G4 は招待の状態と同伴者の数までを見て、席の数は見ない）
- **表示名の長さと前後の空白**: G1 は空か空白だけの表示名を断ることを見る。50 文字を超える名前を断ること、前後の空白を削って保存することは見ない
- **フォームの一部だけの送信**: 画面は全部の欄を送るので、V1 は全部の欄を埋めたフォームだけを生成する。編集で名前や会場を空欄にした送信、開催日だけの送信（開場日時が古い日付のまま残る）は作らない
