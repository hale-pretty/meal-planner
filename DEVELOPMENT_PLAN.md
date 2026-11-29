# Development Plan

Updated **29 November 2026**. Build the [requirements](REQUIREMENTS.md) using the [architecture](ARCHITECTURE.md), one reviewed feature at a time.
Detailed implementation history is preserved in [Development History](DEVELOPMENT_HISTORY.md); this dashboard is the current roadmap.

## Working agreement

**Select → plan → implement → test → review → commit → stop.**

1. Choose one feature. Inspect the code, explain the approach, dependencies and acceptance checks, and discuss decisions before coding.
2. Implement only the agreed scope after the user requests it. Discuss changes to user-visible behavior, data policy or failure behavior first; explain important concepts as they arise.
3. Report checks as passed, failed, skipped or blocked, with repeat commands linked below. Required checks still blocked mean the feature is not complete.
4. Review the behavior and diff together. Commit only when requested, include only reviewed changes, report the hash, and do not push automatically.
5. Stop after that feature. Select the next one together; a roadmap entry does not authorize its implementation.

Track implementation, verification and commit status separately. Implementation alone does not mean approval or a complete live test.
Keep credentials in ignored backend configuration; never expose them in browser variables, logs or commits. Treat external content and AI output as untrusted, validate inputs and bound AI usage. Purchases, payments, destructive actions and security-setting changes require explicit approval; checkout/payment remain manual.

## Current state

Status audited against Git and the working tree. Verification below is **previously recorded evidence**, not a fresh application-test run for this documentation update.

| Task / feature | Implementation and commit status | Verification / remaining limits |
| --- | --- | --- |
| T00–T04 — Foundation | Committed: documentation, Spring Boot, React, PostgreSQL, catalog and preference API | Historical checks in the archive; baseline through `fcbc2ba` |
| T05–T10 — Visitor flow | Committed baseline: preferences, samples, recipe details, serving changes, checklist, storage and matching | Follow-up shopping changes remain uncommitted under T15 |
| T11 — Cart integration discovery | Documented historical findings | Retailer permission remains unresolved; discovery is not evidence of supported third-party integration |
| T13–T14 — Live AI and recovery | Committed baseline: providers, validation, limits, timeouts, repair and UI refresh (`a3d28cc`, `dd6a316`) | Manual real-provider and culinary review are not recorded complete |
| Recipe library and sample integration — follow-ups to T05–T07 | Committed: 90 recipes (`b0b7d5e`), expanded cuisines/dish name (`ef02650`), sample-mode integration (`3033756`) | Research records remain pending human review and are not cooking-tested |
| T15 — Reviewed shopping expansion | Implemented, uncommitted: 70 ingredient policies, 75 product records, Asia Market, source mappings, sample shopping, pack defaults, store grouping and storage v4 | Data/behavior review outstanding; fingerprint review issue tracked in T19 |
| T18 — Shared cart infrastructure | Implemented, uncommitted: per-store actions, partial-list transfer, queue validation, quantity checks and manual recovery | Mocked tests cover cross-store protection and uncertain writes; one active queue at a time |
| T18a — Dunnes | Original prototype committed (`94eb3b0`); shared-helper updates uncommitted | Complete eligible-product flow passed live on 8 November; this is historical evidence, not a pass for every current dish |
| T18b — Tesco | Adapter/fixes implemented, uncommitted; latest build v0.3.3 | Add/Update helper logic persisted live on 27 November; installed handoff rejected an old active queue. Full queue check awaits clearing it and reloading |
| T18c — Asia Market | Adapter implemented, uncommitted | Mocked tests and read-only store checks passed; live cart write remains unverified |
| T12 — Checklist export | Planned | Copy, manual-copy recovery and print layout not implemented |
| T16 — Accessibility and complete journeys | Planned final review | Earlier UI improvements exist; complete desktop/mobile, keyboard and print acceptance remains pending |
| T17 — Packaging and CI | Planned | Full-stack containers, CI and fresh-environment handoff remain pending |

Detailed evidence, maintenance rules and repeat commands: [backend](backend/README.md), [frontend](frontend/README.md), [shopping data](data/shopping/README.md), [cart helper](extension/README.md) and [historical Dunnes QA](extension/LIVE_QA.md).
Original IDs are retained: **T16 = accessibility, T17 = packaging/CI, T18 = cart helpers**. The historical reuse of T16/T17 for store adapters is superseded by T18b/T18c.

## Decisions needing review

These are current implementation choices to review, not new approvals or changes made by this documentation reset.

- **Sample availability:** seven recipes are offered; 83 are archived from public samples until shopping coverage is reviewed. All 90 source records remain intact. There is no promise of an active sample for every supported cuisine.
- **Shopping coverage:** supported stores jointly cover a recipe; selecting one store does not guarantee all its ingredients are available there. Links and review dates do not guarantee live stock or prices.
- **Quantity defaults:** uncertain purchases start at one editable pack. This is not a conversion of the recipe amount. Recipes with unclear serving yields retain their original batch; source-supported serving changes scale quantities without editing source files.
- **Source-to-purchase choices:** exact ingredient identities, documented alternatives, optional extras and component batches affect shopping lists. Review these mappings and their coverage gaps under T15.
- **AI restrictions:** generation is limited to approved ingredient identities with active product coverage; unsupported ingredients are excluded from its allowed catalog.
- **Fingerprint failure behavior:** a source-file hash mismatch currently prevents the entire backend from starting. Windows CRLF checkout changes can cause a false mismatch. Both portability and the runtime response need agreement under T19; per-recipe fallback has not been approved.
- **Cart operation:** queues are local, one store at a time. Old paused lists block new batches; uncertain writes require a manual basket check before continuing. Complete live verification must be recorded separately for each retailer.

## Next features

**Stabilize the current work first. Next action: plan T19 only.** No runtime fix or new product feature is authorized by this documentation update.

| Order | Feature / checkpoint | Completion criteria to agree and verify |
| --- | --- | --- |
| 1 | T19 — Recipe integrity and startup reliability | Agree on fingerprint portability and mismatch behavior before implementation. Unchanged Windows/LF checkouts start successfully; genuine stale mappings are detected under the agreed policy |
| 2 | T15 — Review shopping expansion | Review active/archive decisions, ingredient mappings, pack defaults, AI restrictions and pending checks; confirm the intended behavior with the user |
| 3 | T18 — Complete retailer verification | Track T18a/b/c independently. Preserve the Dunnes evidence and recheck affected shared behavior; finish Tesco's installed queue after clearing/reloading; verify Asia Market's live cart flow. Record any user-approved deferral explicitly |
| 4 | Review and commit stabilized changes | Prepare dependency-aware, feature-sized groups; rerun relevant checks and review the diffs. Commit only when requested; do not bundle unrelated changes or rewrite applied migrations |
| 5 | T12 — Checklist copy and print | Agree the export format; verify quantities/states, denied-clipboard recovery and desktop/mobile print preview |
| 6 | T16 — Accessibility and complete journeys | Verify keyboard/focus, responsive layouts, notices, restoration, clear-data behavior and sample/live error recovery; keep culinary review separate |
| 7 | T17 — Reproducible packaging and CI | Verify documented sample startup in a fresh environment and automated frontend/backend/database/browser checks; keep live AI optional and skipped checks visible |

Only the selected feature receives a detailed implementation plan. Hosting, visitor accounts, weekly planning, live pricing, checkout and payments remain separate future work.
