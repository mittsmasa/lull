import { describe, expect, it } from "vite-plus/test";
import { acceptPerformerInvitation } from "@/app/join/[token]/_actions";
import { createUser } from "../factories";
import { loginAs, logout } from "../helpers/auth";

// 受諾の可否と効果は tests/oracles/guards.oracle.db.test.ts（G1〜G4）が見る。
// guards oracle は戻り先の URL と空の表示名を見ないので、その 2 つだけここに残す

describe("acceptPerformerInvitation", () => {
  it("未ログインなら returnTo 付きでログインページへリダイレクト", async () => {
    logout();
    await expect(
      acceptPerformerInvitation("tok-xyz", "出演者"),
    ).rejects.toThrow("REDIRECT:/?returnTo=%2Fjoin%2Ftok-xyz");
  });

  it("displayName が空ならエラー", async () => {
    const user = await createUser();
    loginAs(user);
    const result = await acceptPerformerInvitation("any-token", "  ");
    expect(result).toMatchObject({
      error: expect.stringContaining("表示名"),
    });
  });
});
