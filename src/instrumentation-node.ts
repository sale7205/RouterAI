import { auditConfig } from "@/lib/server/config";
import { logWarning } from "@/lib/server/monitoring";

/** Node-only start-up work, imported from instrumentation.ts. */
export function checkConfiguration(): void {
  const { errors, warnings } = auditConfig();
  for (const warning of warnings) logWarning(`[config] ${warning}`);

  if (errors.length > 0) {
    const summary = errors.map((error) => `  - ${error}`).join("\n");
    if (process.env.NODE_ENV === "production") {
      // Refusing to start beats starting half-configured and failing on a
      // customer's request, or writing data with a key that cannot read it back.
      throw new Error(`Configuration errors:\n${summary}`);
    }
    console.error(`[config] Configuration errors:\n${summary}`);
  }
}
