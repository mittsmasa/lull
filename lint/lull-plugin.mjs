// このリポジトリだけの lint ルール。vite.config.ts の lint.jsPlugins で読む。
// 二度以上直した間違いだけを置く。エラー文には、代わりに使うものとファイルを書く。
// ルールの一覧と理由は CLAUDE.md の「繰り返した間違いと、守らせる仕組み」を見る

/** `_actions` から import した Server Action を、callAction の外で使わせない */
const callAction = {
  meta: { type: "problem" },
  create(context) {
    const insideCallAction = (node) => {
      for (let p = node.parent; p; p = p.parent) {
        if (
          p.type === "CallExpression" &&
          p.callee.type === "Identifier" &&
          p.callee.name === "callAction"
        ) {
          return true;
        }
      }
      return false;
    };
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return;
        if (!/(^|\/)_actions(\.ts)?$/.test(node.source.value)) return;
        for (const specifier of node.specifiers) {
          if (specifier.importKind === "type") continue;
          const [variable] = context.sourceCode.getDeclaredVariables(specifier);
          for (const { identifier } of variable?.references ?? []) {
            // `typeof createEvent` は型だけの参照
            if (identifier.parent.type === "TSTypeQuery") continue;
            if (insideCallAction(identifier)) continue;
            context.report({
              node: identifier,
              message: `Server Action の ${identifier.name} を直接使うと、通信が切れたときに画面ごと落ちます。src/lib/call-action.ts の callAction(() => ${identifier.name}(…)) で呼び、sent が false のときの文を出してください。`,
            });
          }
        }
      },
    };
  },
};

const INVITATION_RULES = "src/lib/invitation-admin.ts";

/**
 * invalidatedAt の値を、持ち主のファイルの外で判定に使わせない。
 * 別のオブジェクトや関数へ値を渡すだけの形と、drizzle の列（invitations.invalidatedAt）は通す
 */
const invitationState = {
  meta: { type: "problem" },
  create(context) {
    if (context.filename.replaceAll("\\", "/").endsWith(INVITATION_RULES)) {
      return {};
    }
    const isDecision = (node) => {
      const p = node.parent;
      switch (p.type) {
        case "UnaryExpression":
          return p.operator === "!";
        case "BinaryExpression":
        case "LogicalExpression":
          return true;
        case "IfStatement":
        case "ConditionalExpression":
          return p.test === node;
        default:
          return false;
      }
    };
    const report = (node) =>
      context.report({
        node,
        message: `invalidatedAt を直接比べると、招待が無効かどうかの規則が場所ごとにずれます。${INVITATION_RULES} の isInvalidated(invitation) を使ってください。操作できるかどうかは、同じファイルの canInvalidate、canProxyChange、canDeleteInvitation で決めます。`,
      });
    return {
      // 分割代入で取り出した値（`({ invalidatedAt }) => invalidatedAt !== null`）
      Identifier(node) {
        if (node.name === "invalidatedAt" && isDecision(node)) report(node);
      },
      MemberExpression(node) {
        if (node.computed || node.property.name !== "invalidatedAt") return;
        if (
          node.object.type === "Identifier" &&
          node.object.name === "invitations"
        ) {
          return;
        }
        const value =
          node.parent.type === "ChainExpression" ? node.parent : node;
        if (isDecision(value)) report(node);
      },
    };
  },
};

const FORMATTERS = "src/lib/format.ts";

/** 日時と金額の表記を、format.ts の外で組み立てさせない */
const useFormat = {
  meta: { type: "problem" },
  create(context) {
    if (context.filename.replaceAll("\\", "/").endsWith(FORMATTERS)) return {};
    const report = (node, name) =>
      context.report({
        node,
        message: `${name} を直接使うと、表記や時差の扱いが画面ごとにずれます。${FORMATTERS} の関数を使ってください（金額は formatYenJa と formatYenNumber、日時は formatDatetimeWeekday など）。合うものが無ければ、そのファイルに足します。`,
      });
    return {
      MemberExpression(node) {
        if (node.computed) return;
        if (/^toLocale(Date|Time)?String$/.test(node.property.name)) {
          report(node, node.property.name);
        }
      },
      Identifier(node) {
        if (node.name !== "Intl") return;
        const p = node.parent;
        if (p.type === "MemberExpression" && p.object === node) {
          report(node, "Intl");
        }
      },
    };
  },
};

export default {
  meta: { name: "lull" },
  rules: {
    "call-action": callAction,
    "invitation-state": invitationState,
    "use-format": useFormat,
  },
};
