# Native methods

This is the full method behind the Data Research skill. Use the phase below that the study is in. These methods do not widen the job the owner asked for. Honor the owner's existing choices and authority, and skip inapplicable acquisition or optional presentation work with a concrete reason.

# Data Research

## Purpose

Design and execute a reproducible data study without turning a plausible scrape into a
publishable claim prematurely. Leave one traceable evidence package whose raw observations,
transformations, exclusions, analysis, and public conclusions reconcile.

## Operating boundaries

- Use purpose-built tools, datasets, and connectors before general page reading when they offer
  equivalent authoritative data.
- Verify licensing, attribution, access terms, and publication rights before collection. Free
  access does not imply permission to republish.
- Do not bypass authentication, CAPTCHAs, paywalls, access controls, or explicit source limits.
- Collect only data needed for the approved study and avoid personal or sensitive data unless
  the user has clear authority and the study requires it.
- Separate source observations, derived measures, interpretation, and speculation.
- Do not change the candidate set, metric, denominator, signal lexicon, thresholds, or weights
  mid-run without versioning the study and rerunning affected stages.
- Do not force a winner, causal claim, or ordinal ranking the evidence cannot support.
- Preserve working data non-destructively. Never delete inconvenient rows or overwrite raw
  captures to make the final result cleaner.
- Treat a working scraper, successful request, or complete-looking spreadsheet as intermediate
  evidence, not proof the study is correct.

## Inputs

Required:

- `STUDY_QUESTION`: the precise claim or decision the study should test. If the request is only
  a topic, convert it into a measurable question and mark it proposed until approved.
- `POPULATION`: candidate-set rule, geography, period, entity type, and inclusion and exclusion
  criteria. Stop if the claimed population cannot be matched to a collectable sample.
- `MEASURE`: unit of analysis, numerator, denominator, metric formula, aggregation level, and
  intended comparisons. Resolve ambiguity before collection.
- `OUTPUT_DIR`: safe destination for the evidence package. Here it is one artifact project made
  for the study; never scatter raw captures across unrelated projects or leave them only in a
  tool result.

Required before publication, but discoverable during design:

- `SOURCE_PLAN`: sources, direct URLs or endpoints, access method, licence, attribution,
  expected fields, update cadence, and known limitations.

Optional:

- `SIGNAL_PLAN`: versioned terms, categories, labels, language variants, ambiguity notes, and
  any preregistered weights for text, review, or severity studies.
- `EDITORIAL_ANGLE`: the hoped-for story or decision use. Treat it as a hypothesis, never as a
  result the analysis must produce.
- `BUDGET_AND_LIMITS`: cost, time, request-rate, and coverage constraints. Surface the coverage
  tradeoff before collection when the full population is infeasible.

## Workflow

1. **Select the concept before freezing it.** Skip this step when the user supplies an already
   approved question. When the request is a topic, asks what study to run, or asks for alternatives,
   propose materially distinct, collectable concepts and compare them with live evidence. Record
   the comparison in the proposed contract or a `concept-screen.md`: novelty against the publisher's
   corpus and closest existing studies; a named audience and evidence of likely use or coverage when
   publication is intended; consequential value even if the result is null or tied; coherence among
   the question, population, variables, and intended claim; source authority, coverage, and
   publication rights; reproducibility; and cost and operational risk. Treat easy, cheap, reliable
   collection as a positive feasibility signal; never penalize a concept for being simple when the
   complete comparison supports it. Recommend or reject from the whole array rather than letting one
   ordinary factor act as a veto. A single factor may reject only when it is a hard blocker, such as
   no lawful publication path, an uncollectable population, a measure that cannot answer the
   question, or evidence that cannot support the intended claim. State unknown demand or novelty as
   unknown, explain material tradeoffs and hard blockers, and obtain approval before freezing the
   selected concept.

2. **Freeze the study contract.** Define the question, population, unit, metric, denominator,
   candidate-set rule, period, geography, languages, minimum base, exclusions, and success and
   stop conditions. Version this contract. A later material change creates a new run version.

3. **Select and verify sources.** Prefer primary, official, or licensed structured sources.
   For every candidate source, make a real sample read, confirm the returned fields and date,
   record its licence and attribution, and identify missing coverage or semantic traps. Do not
   treat HTTP success or catalogue metadata as validation of the data.

4. **Design the artifact package.** Read
   [references/study-package.md](study-package.md) before collection. Create its
   manifest and schema first so every observation, exclusion, and transformation has a durable
   destination and stable identifier.

5. **Pre-register judgment calls.** Freeze classification rules, signal terms, translations,
   ambiguous senses, deduplication keys, minimum bases, missing-data treatment, weights, and
   tie handling. For a domain-specific lexicon, perform a domain pass rather than relying on
   generic synonyms. Stop adding terms when marginal coverage no longer justifies collection
   cost; record the reasoning instead of aiming at a quota.

6. **Collect ethically and checkpoint.** Use the least fragile authorized surface. Throttle and
   jitter repeated requests, preserve cursors and stable IDs, append or stage writes safely, and
   checkpoint often enough to resume without recollecting prior pages. On rate limiting, slow
   down; switching to another tool for the same source is not a rate-limit workaround. On an access-control block,
   stop or use an authorized alternative source.

7. **Normalize without erasing provenance.** Keep immutable raw observations. Produce a
   normalized table through explicit transformations, preserving source ID, source URL,
   capture time, raw value, normalized value, transformation version, and exclusion reason.
   Deduplicate at the declared unit, not by visual similarity or convenient row count.

8. **Validate semantics and coverage.** Reconcile the processed entity IDs to the candidate
   entity IDs, not merely the counts. Check missingness, duplicates, date and geography drift,
   field meaning, and denominator consistency. For keyword or review matches, read evidence in
   context and retain an auditable snippet or source locator with each exclusion.

9. **Apply tiered review.** Sampling may estimate false-positive rates only for entities that
   cannot affect a reported boundary. Fully inspect all matched evidence for leaders,
   near-leaders, small-base entities, and any row whose plausible correction could change a
   crown, cluster, or headline. Verify both the lower and upper plausible bounds.

10. **Analyse with uncertainty visible.** Use appropriate intervals or uncertainty treatment for
   the metric. Rare-event rates with overlapping intervals form a tied cluster, not a clean 1-N
   order. Preregister composite or severity scores, publish their components and weights, report
   them alongside the simple metric, and run a sensitivity check. A one-directional severity
   score can identify the most severe end; its lowest value does not prove the opposite quality.

11. **Generate every deliverable from one matrix.** Produce the methodology, clean reader
    table, working table, raw data, exclusions, CSV exports, manifest, and regeneration or
    reconciliation code from the same approved matrix. Rebuild dependent artifacts after any
    correction; do not patch repeated numbers by hand.

12. **Reconcile independently.** Compare every count with a server-reported total, alternate
    aggregation, or second calculation where available. Assert candidate and processed ID-set
    equality. Scan all artifacts for orphan numbers, stale values, pending cells, and conflicting
    labels. Investigate gaps; do not average them away.

13. **Prepare editorial handoff.** State the strongest supported finding, tied or unresolved
    results, scope, method, limitations, direct sources, and claims the study cannot support.
    Do not draft publicity while the data contract or crown remains unresolved.

## Decision rules

- If the user names a source, validate that source and its publication rights before designing
  around it. If no source is named, compare candidates on authority, coverage, semantics,
  freshness, reproducibility, licence, and cost before selecting one.
- For review-based local-venue studies, choose the platform with the deepest relevant and
  comparable review base for the specific vertical and geography. Do not assume one platform
  wins every domain.
- If a full census is infeasible, define a reproducible sample and narrow the claim to that
  sample. Do not imply universal coverage.
- If an entity falls below the preregistered minimum base, report it separately or exclude it
  with reason; never crown it.
- If a signal term has multiple meanings or is biased by entity type, validate it in context,
  split or exclude it, and disclose the rule.
- If uncertainty intervals overlap at a decision boundary, report a tied cluster or tiers.
  Choose a different angle only when it was not engineered after seeing the result.
- If a weighting or denominator change is proposed after results are visible, label it
  exploratory, preserve the preregistered result, and run a sensitivity comparison.
- Reject unexplained record shrinkage: a table that lost rows between two steps is investigated
  before anything is derived from it.
- If evidence collection is incomplete, mark the package `partial` and enumerate missing IDs,
  fields, or sources. A partial result may guide next work but cannot support a complete-study
  headline.

## Resources

- Read [references/study-package.md](study-package.md) before collection and use it
  again during reconciliation. It defines the canonical evidence-package artifacts, manifest
  fields, table layers, and status vocabulary.

## Validation

The study passes only when:

1. When the workflow selected the concept, a cold reviewer can use the recorded comparison and
   evidence to explain why it fits the stated use better than the alternatives, confirm the whole
   array was considered without penalizing easy collection, distinguish tradeoffs from hard
   blockers, identify what remains unknown about novelty or demand, and locate human approval.
2. The candidate ID set equals the union of processed IDs and explicitly excluded IDs, and every
   exclusion has a recorded reason.
3. Raw captures are immutable and every normalized or derived value traces through a recorded
   transformation to source ID, direct source locator, and capture time.
4. Numerators, denominators, units, periods, geography, language, filters, and minimum-base rules
   are consistent across entities or differences are disclosed and prevent invalid comparison.
5. Ambiguous matches have contextual evidence, every headline-sensitive entity received full
   review, and no lower-bound or sample estimate is presented as a verified crown.
6. Independent totals or calculations reconcile within an explicitly explained tolerance; any
   unresolved discrepancy changes the affected status to `partial` or `blocked`.
7. Uncertainty, ties, missingness, exclusions, weights, and sensitivity results are visible in
   both the working analysis and reader-facing methodology.
8. The reader deliverables open cleanly, contain no unexplained blank or `pending` cells, and
   match the approved matrix and manifest value for value.
9. A cold reviewer can reproduce the candidate set, collection path, transformations, metric,
   and ranking from the package without relying on anything you remember but did not write down.
10. The public claim names the real sample and does not overstate causality, completeness,
   precision, representativeness, or publication rights.

## Completion

Lead with the strongest supported result and the study status: `complete`, `partial`, or
`blocked`. Name the approved matrix, manifest, source evidence, reconciliation result, and
remaining limitations. List `Deviations` and `Assumptions made`; write `none` when each is empty.
Do not call the study published, approved, or press-ready until its evidence package passes these
checks and any required human review is recorded.
