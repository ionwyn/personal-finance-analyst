import type { ReactNode } from "react";

/** Shows something once its data is ready. Goes inside a `<Suspense>`, which holds the space until then. */
export async function When<T>({
  ready,
  children,
}: {
  ready: Promise<T>;
  children: (data: T) => ReactNode;
}) {
  return children(await ready);
}
