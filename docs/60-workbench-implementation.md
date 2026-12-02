# Workbench implementation plan

**Goal:** A quiet, compact native UI Testing workbench, backed by the existing Host data and permissions.

**Architecture:** Keep the existing Client factory and Typert contract. Embed a scoped stylesheet in its generated module. Separate project/home, drawer, and selected-run workspace; use the existing operation and evidence components behind accessible navigation. Adapt to plugin container width, not screen width.

- Home and drawer: materialize five user intents over existing four run enums. Keep creation an explicit operation (start separately, or explicit start after creation only if already supported). List recent real runs; Automation approval stays explicit.
- Run workspace: retained tab and selection state; Explorer groups real page states, displays validated PNG evidence, exposes relationship and detail views; design and evidence components stay source-backed.
- Results: outcome vs applicability, model vs templates, report text and download. Do not imply editable unsupported settings or store credentials.
- Verification: exercise client contracts and Host/build tests, pack a distinct immutable candidate, use existing official constrained installer; capture installed Desktop only when confirmed visible. Preserve existing version and credentials, update UX/workstate documentation.
- Focus: zero runs vs zero verified, long values, unsafe response text, narrow plugin area, cancellation safeguards and no synthetic screenshot presented as real.
