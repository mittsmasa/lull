import {
  Children,
  cloneElement,
  type HTMLAttributes,
  isValidElement,
  type Ref,
  type RefCallback,
  useMemo,
} from "react";

type Props = Record<string, unknown>;

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") return ref(node);
  if (ref) ref.current = node;
}

/** 2 つの ref に同じ要素を渡す。片方しかなければ、それをそのまま使う */
function mergeRefs<T>(
  a: Ref<T> | undefined,
  b: Ref<T> | undefined,
): Ref<T> | undefined {
  if (!a || !b) return a ?? b;
  const merged: RefCallback<T> = (node) => {
    const cleanups = [a, b].map((ref) => {
      const cleanup = assignRef(ref, node);
      return typeof cleanup === "function"
        ? cleanup
        : () => assignRef(ref, null);
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  };
  return merged;
}

/** 子の props を優先する。イベントは子、親の順に両方呼び、className と style はまとめる */
function mergeProps(parent: Props, child: Props): Props {
  const merged = { ...parent, ...child };
  for (const key of Object.keys(child)) {
    const own = child[key];
    const outer = parent[key];
    if (
      /^on[A-Z]/.test(key) &&
      typeof own === "function" &&
      typeof outer === "function"
    ) {
      merged[key] = (...args: unknown[]) => {
        own(...args);
        outer(...args);
      };
    } else if (key === "className") {
      merged[key] = [outer, own].filter(Boolean).join(" ");
    } else if (key === "style") {
      merged[key] = { ...(outer as object), ...(own as object) };
    }
  }
  return merged;
}

/** asChild の実体。自分は要素を出さず、受け取った props を 1 つの子に渡す */
export function Slot({
  children,
  ref,
  ...props
}: HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> }) {
  // Server Component から渡した子は遅延の参照で届くことがある。toArray が中身に解決する
  const [child] = Children.toArray(children);
  const element = isValidElement<Props>(child) ? child : null;
  const childRef = element?.props.ref as Ref<HTMLElement> | undefined;
  const mergedRef = useMemo(() => mergeRefs(ref, childRef), [ref, childRef]);
  if (!element) return null;
  return cloneElement(element, {
    ...mergeProps(props, element.props),
    ref: mergedRef,
  });
}
