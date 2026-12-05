# 手放した観点

単体テストを oracle に置き換えたときに、oracle の法則が見なくなった観点を、まとまりごとに記録する。法則が覆う観点と、gap check で gap として残らなかった観点はここに書かない。

## 招待一覧の管理

対象: `src/lib/invitation-admin.ts`（oracle: `invitation-admin.oracle.test.ts`）。削除したテスト: `src/lib/invitation-admin.test.ts`（22 件）。

- `invitationQueryString` が出す文字列の項目の並び順（filter、issuer、q の順）。L3 は、文字列に出る項目の集合と、読み直して同じクエリに戻ることだけを見る
- `invitationQueryString` の符号化の具体的な形（日本語を `%E5%B1%B1…` にし、空白を `+` にする）。読み直して同じ値に戻れば、どの形でも受け入れる
