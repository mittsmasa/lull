import { describe, expect, it } from "vite-plus/test";
import {
  SPLASH_ATTR,
  SPLASH_GATE_SCRIPT,
  type SplashEnv,
  shouldShowSplash,
} from "./splash-gate";

const app: SplashEnv = {
  standalone: true,
  reducedMotion: false,
  shownThisSession: false,
};

describe("shouldShowSplash", () => {
  it("ホーム画面から起動して、このセッションで初めてなら出す", () => {
    expect(shouldShowSplash(app)).toBe(true);
  });

  it("ブラウザで開いたときは出さない", () => {
    expect(shouldShowSplash({ ...app, standalone: false })).toBe(false);
  });

  it("reduced-motion では出さない", () => {
    expect(shouldShowSplash({ ...app, reducedMotion: true })).toBe(false);
  });

  it("同じセッションで 2 回目は出さない", () => {
    expect(shouldShowSplash({ ...app, shownThisSession: true })).toBe(false);
  });
});

/** `<head>` のスクリプトを、偽の window と document で走らせる */
function runGateScript(media: {
  standalone: boolean;
  reduced: boolean;
  /** iOS の Safari がホーム画面から起動したときだけ持つ navigator.standalone */
  iosStandalone?: boolean;
}) {
  const storage = new Map<string, string>();
  const attrs = new Map<string, string>();
  const window = {
    matchMedia: (q: string) => ({
      matches: q.includes("standalone") ? media.standalone : media.reduced,
    }),
  };
  const document = {
    documentElement: {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
    },
  };
  const sessionStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  };
  const navigator = media.iosStandalone ? { standalone: true } : {};
  const run = () =>
    new Function(
      "window",
      "document",
      "sessionStorage",
      "navigator",
      SPLASH_GATE_SCRIPT,
    )(window, document, sessionStorage, navigator);
  return { run, marked: () => attrs.has(SPLASH_ATTR), attrs };
}

describe("SPLASH_GATE_SCRIPT", () => {
  it("ホーム画面からの起動では、最初の 1 回だけ html に印を付ける", () => {
    const gate = runGateScript({ standalone: true, reduced: false });
    gate.run();
    expect(gate.marked()).toBe(true);

    gate.attrs.clear();
    gate.run();
    expect(gate.marked()).toBe(false);
  });

  it("iPhone のホーム画面からの起動（navigator.standalone）でも印を付ける", () => {
    const gate = runGateScript({
      standalone: false,
      reduced: false,
      iosStandalone: true,
    });
    gate.run();
    expect(gate.marked()).toBe(true);
  });

  it("ブラウザで開いたときは印を付けない", () => {
    const gate = runGateScript({ standalone: false, reduced: false });
    gate.run();
    expect(gate.marked()).toBe(false);
  });
});
