/**
 * Compares Router's model list and rate card with Vercel AI Gateway's public
 * catalog (provider list prices, no markup). Run it before a pricing change
 * and every so often: providers move prices and retire models.
 *
 *   npm run models:check
 *
 * Exits non-zero if a model is missing from the gateway, so it can gate a
 * deploy if you want it to.
 */
import { MODEL_RATES } from "@/lib/billing/rate-card";
import { MODELS } from "@/lib/models";

interface CatalogEntry {
  id: string;
  pricing?: { input?: string | number; output?: string | number };
}

const perMillion = (value: string | number | undefined) =>
  value === undefined ? undefined : Math.round(Number(value) * 1_000_000 * 10_000) / 10_000;

async function main() {
  const response = await fetch("https://ai-gateway.vercel.sh/v1/models");
  if (!response.ok) throw new Error(`Catalog request failed: HTTP ${response.status}`);
  const catalog = new Map(
    ((await response.json()) as { data: CatalogEntry[] }).data.map((entry) => [entry.id, entry]),
  );

  let missing = 0;
  let drift = 0;
  console.log(`\n${"model".padEnd(28)}${"gateway id".padEnd(36)}${"card in/out".padEnd(16)}gateway in/out`);
  for (const model of MODELS) {
    const rate = MODEL_RATES[model.id];
    const entry = model.gatewayId ? catalog.get(model.gatewayId) : undefined;
    const card = rate ? `${rate.inputUsdPerMillion}/${rate.outputUsdPerMillion}` : "—";
    if (!entry) {
      missing += 1;
      console.log(`${model.id.padEnd(28)}${(model.gatewayId ?? "(none)").padEnd(36)}${card.padEnd(16)}NOT IN CATALOG`);
      continue;
    }
    const input = perMillion(entry.pricing?.input);
    const output = perMillion(entry.pricing?.output);
    const moved = rate && (input !== rate.inputUsdPerMillion || output !== rate.outputUsdPerMillion);
    if (moved) drift += 1;
    console.log(
      `${model.id.padEnd(28)}${entry.id.padEnd(36)}${card.padEnd(16)}${input}/${output}${moved ? "   <- update rate-card.ts" : ""}`,
    );
  }

  console.log(`\n${missing} missing, ${drift} with a different price.\n`);
  if (missing > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
