# Live cart-helper QA — 2026-11-08

Browser: Google Chrome, profile `projects` (`Profile 5`), via a fresh Playwright MCP extension connection.

Scenario: Dinner, maximum 45 minutes, Chicken and rice skillet, 2 servings. Create the grocery checklist and send the two eligible Dunnes products: one Rice pack and one Carrots pack. Chicken has no reviewed product match and is excluded by the app.

## Findings

1. The catalog Carrots URL ends in `-100704661`, without `-id-`. Dunnes prefixes it with `/sm/delivery/rsid/258`. The old SKU parser returned no ID, so the background compared whole paths and refused the redirected page. The parser now accepts both URL formats, and DOM selection uses the same shared parser.
2. After reloading that fix, Carrots added automatically. The live basket moved from Rice 1 / Carrots 0 (€1.75) to Rice 1 / Carrots 1 (€3.74). The requested additional Rice pack was not added. Thus the full flow is not yet a pass.
3. Suspected second failure: a transient Add button can appear before an existing basket quantity is rendered. The helper now waits for the initial control type and quantity to remain stable for 2.5 seconds before recording its baseline. This is a settling heuristic, not independent basket verification.

## Validation

- Build and strict TypeScript check passed.
- 16 unit tests passed after the shared SKU-parser fix.
- 5 Playwright extension browser tests passed after the settling change. The multi-product test now includes a legacy Carrots URL, a delivery-route change, and delayed restoration of an existing quantity before adding two more packs.
- The initial-quantity settling change was reloaded and tested live: Carrots increased from 1 to 2, but Rice remained 1. A separate diagnostic DOM click on the fully loaded Rice increment button succeeded (POST cart 202, followed by GET cart 200), leaving Rice 2 / Carrots 2 (€7.48). This diagnostic click is not a helper happy-path pass.
- A further change now waits for the displayed target quantity to remain stable for 2.5 seconds before navigating. This addresses the suspected cancellation of an in-flight or debounced cart save after an optimistic stepper update. Its updated live build still needs an extension reload and verification.
- No checkout or payment action was taken. One explicit diagnostic increment was performed on Rice through MCP to distinguish site control behavior from the helper handoff. It succeeded; the helper failure remains recorded above.

## Final live verification — PASS for eligible products

After reloading the build that waits for the displayed target quantity to remain stable before navigating:

- Refreshed Meal Planner's Chicken and rice skillet grocery checklist (2 servings), selected Dunnes, and clicked **Add 2 products to Dunnes cart** once.
- Baseline: Rice 2 / Carrots 2, total €7.48.
- Waited for the helper to process the list. No manual add, increment, or manual-continue action was used during this run.
- Reloaded the Rice page, then opened the Dunnes **My Cart** dropdown to verify persisted basket quantities independently of the helper's status.
- Result: Rice **3** (€5.25) / Carrots **3** (€5.97), total **€11.22**, six packs across two product lines.
- Chicken remains excluded because the app has no reviewed product match; the test passes for the two eligible products, not every recipe ingredient.
- No Review Cart, checkout, or payment action was taken.

Evidence: `.playwright-mcp/page-2026-11-08T23-38-46-240Z.yml` records the My Cart dropdown with both quantities at 3. The observed live result supports the navigation-timing fix; the 2.5-second stability interval remains a heuristic and does not independently confirm a cart API response inside the extension.
