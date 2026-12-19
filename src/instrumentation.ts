/**
 * Next.js calls `register` once per server start and `onRequestError` for any
 * error thrown while rendering a page or running a route handler that the
 * handler itself did not catch.
 */
export async function register() {
  // Written as a positive check so the bundler drops the Node-only import
  // from the edge build entirely.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkConfiguration } = await import("./instrumentation-node");
    checkConfiguration();
  }
}

export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string },
) {
  const { reportError } = await import("@/lib/server/monitoring");
  reportError(error, {
    where: context.routePath || "unknown",
    tags: {
      method: request.method,
      routeType: context.routeType,
      routerKind: context.routerKind,
    },
  });
}
