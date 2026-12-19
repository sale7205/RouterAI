/**
 * Prints the rate card and the margin each plan earns, so pricing is a thing
 * you can look at rather than a number buried in a config file.
 *
 *   npm run pricing
 *
 * Re-run it after editing src/lib/billing/rate-card.ts.
 */
import { MODEL_RATES, RETAIL_MARGIN } from "@/lib/billing/rate-card";
import { PLANS, TOP_UP_PACKS } from "@/lib/billing/plans";
import { MICROS_PER_USD } from "@/lib/billing/money";

const usd = (micros: number) => `$${(micros / MICROS_PER_USD).toFixed(2)}`;
const pad = (value: unknown, width: number) => String(value).padEnd(width);
const padStart = (value: unknown, width: number) => String(value).padStart(width);

console.log(`\nRetail margin multiplier: ${RETAIL_MARGIN}×\n`);

console.log("RATE CARD — USD per 1M tokens");
console.log(
  `  ${pad("model", 28)}${pad("tier", 10)}${padStart("cost in", 10)}${padStart("cost out", 10)}${padStart("sell in", 10)}${padStart("sell out", 10)}`,
);
for (const [id, rate] of Object.entries(MODEL_RATES)) {
  console.log(
    `  ${pad(id, 28)}${pad(rate.tier, 10)}` +
      `${padStart(rate.inputUsdPerMillion.toFixed(2), 10)}` +
      `${padStart(rate.outputUsdPerMillion.toFixed(2), 10)}` +
      `${padStart((rate.inputUsdPerMillion * RETAIL_MARGIN).toFixed(2), 10)}` +
      `${padStart((rate.outputUsdPerMillion * RETAIL_MARGIN).toFixed(2), 10)}`,
  );
}

console.log("\nPLANS — worst case is a subscriber who spends the whole allowance");
console.log(
  `  ${pad("plan", 10)}${padStart("price", 9)}${padStart("allowance", 11)}${padStart("our cost", 10)}${padStart("gross", 9)}${padStart("margin", 9)}`,
);
for (const plan of PLANS) {
  const cost = plan.allowanceMicroUsd / RETAIL_MARGIN;
  const gross = plan.priceMicroUsd - cost;
  const margin = plan.priceMicroUsd > 0 ? (gross / plan.priceMicroUsd) * 100 : 0;
  console.log(
    `  ${pad(plan.name, 10)}${padStart(usd(plan.priceMicroUsd), 9)}` +
      `${padStart(usd(plan.allowanceMicroUsd), 11)}${padStart(usd(cost), 10)}` +
      `${padStart(usd(gross), 9)}${padStart(`${margin.toFixed(0)}%`, 9)}`,
  );
}

console.log("\n  Typical subscribers spend well under their allowance, so realised");
console.log("  margin sits above these figures. The free plan's cost is customer");
console.log("  acquisition: at full use it is");
const free = PLANS[0];
console.log(`  ${usd(free.allowanceMicroUsd / RETAIL_MARGIN)} per active free user per month.`);

console.log("\nTOP-UP PACKS");
for (const pack of TOP_UP_PACKS) {
  const cost = pack.creditMicroUsd / RETAIL_MARGIN;
  const margin = ((pack.priceMicroUsd - cost) / pack.priceMicroUsd) * 100;
  console.log(
    `  ${pad(pack.name, 14)}${padStart(usd(pack.priceMicroUsd), 9)} buys ${usd(pack.creditMicroUsd)} of usage · margin ${margin.toFixed(0)}%`,
  );
}

console.log(
  "\nStripe takes roughly 2.9% + $0.30 per charge on top of these figures.\n" +
    "Verify every cost in rate-card.ts against the provider's pricing page\n" +
    "before charging anyone.\n",
);
