import "server-only";

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { type PaidMethod, payments } from "@/db/schema";

/**
 * 未受領の残額を、受領 1 回分として payments に足す（手動記録・受付の受領）。
 *
 * 読み取った時点の受領合計（expectedPaidAmount）が、いまも同じときだけ入れる。
 * 同時に 2 回押されても、後着は合計が変わっているので何も入れず、過受領にならない。
 *
 * @returns 行を足したか。false は、読み取りのあとで別の受領が記録された
 */
export async function receiveDue(input: {
  invitationId: string;
  expectedPaidAmount: number;
  amount: number;
  method: Exclude<PaidMethod, "stripe">;
}): Promise<boolean> {
  const now = Date.now();
  const result = await db.run(sql`
    insert into ${payments} (id, invitation_id, amount, method, received_at, created_at)
    select ${crypto.randomUUID()}, ${input.invitationId}, ${input.amount}, ${input.method}, ${now}, ${now}
    where (
      select coalesce(sum(amount), 0) from ${payments}
      where invitation_id = ${input.invitationId} and voided_at is null
    ) = ${input.expectedPaidAmount}
  `);
  return result.rowsAffected > 0;
}
