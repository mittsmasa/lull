import { eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";
import { deleteProgram } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions";
import { db } from "@/db";
import { programPerformers, programPieces, programs } from "@/db/schema";
import {
  addEventMember,
  addProgram,
  addProgramPerformer,
  addProgramPiece,
  createEvent,
  createUser,
} from "../factories";
import { loginAs } from "../helpers/auth";

// 演目の順番・中身・段階・権限は tests/oracles/programs.oracle.db.test.ts（P1・P2）と
// guards.oracle.db.test.ts（G1〜G4）が見る。消した演目の曲と出演者の行が残らないことは
// oracle が観測しないので、ここに残す

async function setupOrganizer(
  eventOverrides: {
    status?: "draft" | "published" | "ongoing" | "finished";
  } = {},
) {
  const user = await createUser();
  const event = await createEvent({ status: "published", ...eventOverrides });
  const organizerMemberId = await addEventMember({
    eventId: event.id,
    userId: user.id,
    role: "organizer",
    displayName: "主催者",
  });
  loginAs(user);
  return { user, event, organizerMemberId };
}

describe("deleteProgram", () => {
  it("CASCADE で pieces / performers が消える", async () => {
    const { event, organizerMemberId } = await setupOrganizer();
    const program = await addProgram({
      eventId: event.id,
      sortOrder: 1,
      type: "performance",
    });
    await addProgramPiece({ programId: program.id, sortOrder: 1, title: "曲" });
    await addProgramPerformer({
      programId: program.id,
      memberId: organizerMemberId,
    });

    const result = await deleteProgram(event.id, program.id);
    expect(result).toBeNull();

    const remaining = await db
      .select()
      .from(programs)
      .where(eq(programs.id, program.id));
    expect(remaining).toHaveLength(0);

    const pieces = await db
      .select()
      .from(programPieces)
      .where(eq(programPieces.programId, program.id));
    expect(pieces).toHaveLength(0);

    const performers = await db
      .select()
      .from(programPerformers)
      .where(eq(programPerformers.programId, program.id));
    expect(performers).toHaveLength(0);
  });
});
