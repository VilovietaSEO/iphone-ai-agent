# Canonical data-study package

Read this reference before collection so every observation has a destination. Use it again
during reconciliation. Adapt file formats to the project, but preserve the layers and fields.
The package is a folder in the study's artifact project, written with the site file tools.

## Required artifacts

```text
<study>/
  README.md
  study-contract.yaml
  run-manifest.json
  data/
    raw/
    normalized.csv
    analysis.csv
    exclusions.csv
  deliverables/
    methodology.md
    reader-results.csv
    working-analysis.csv
  scripts/
    regenerate.*
    reconcile.*
```

- `README.md`: question, status, strongest supported finding, package map, run instructions,
  limitations, deviations, and assumptions.
- `study-contract.yaml`: frozen population, unit, measure, denominator, candidate-set rule,
  period, geography, languages, thresholds, classification rules, and version.
- `run-manifest.json`: machine-readable provenance and run state.
- `data/raw/`: immutable source responses, downloads, captures, or content-addressed pointers.
- `normalized.csv`: one stable row per declared unit with raw-to-normalized provenance.
- `analysis.csv`: the single approved matrix from which narrative and reader artifacts derive.
- `exclusions.csv`: excluded entity or observation ID, source locator, evidence snippet or raw
  pointer, reason code, adjudicator or method, and timestamp.
- `deliverables/`: the reader's view of the study, as the parts under the reader deliverables
  contract below. A spreadsheet workbook cannot be written from this assistant; when the owner
  wants one, say so and hand over the CSV files.
- `regenerate.*`: deterministic rebuild of derived tables and reader deliverables from approved
  inputs.
- `reconcile.*`: deterministic ID-set, count, and cross-artifact consistency checks.

Use another extension or database when volume requires it. Do not collapse raw, normalized, and
analysis layers merely because they fit in one file.

## Manifest fields

Record at least:

```json
{
  "study_id": "stable project identifier",
  "run_id": "unique run identifier",
  "contract_version": "version of frozen design",
  "status": "collecting | validating | complete | partial | blocked",
  "started_at": "ISO-8601 timestamp",
  "completed_at": null,
  "question": "measurable study question",
  "population": {
    "candidate_rule": "reproducible inclusion rule",
    "candidate_ids": [],
    "geography": "declared scope",
    "period": "declared scope",
    "languages": []
  },
  "measure": {
    "unit": "declared unit",
    "numerator": "definition",
    "denominator": "definition",
    "formula": "exact formula or code pointer",
    "minimum_base": "declared threshold"
  },
  "sources": [],
  "queries_or_endpoints": [],
  "cursors_or_checkpoints": [],
  "processed_ids": [],
  "excluded_ids": [],
  "transformations": [],
  "classification_rules": [],
  "weights": [],
  "reconciliation": {},
  "limitations": [],
  "deviations": [],
  "assumptions": []
}
```

Use real values and project-native naming. Never leave the explanatory example strings in a
live manifest.

## Reader deliverables contract

1. `Methodology`: question, source and licence, candidate rule, period, geography, unit,
   numerator, denominator, formula, thresholds, classifications, exclusions, uncertainty,
   limitations, direct URLs, and capture dates.
2. `Reader Results`: only the measures needed to interpret the study, with clear units,
   uncertainty or tied-cluster fields, and no internal pending columns.
3. `Working Analysis`: all intermediate measures, flags, bounds, weights, sensitivity results,
   review tiers, and adjudication status. Keep it; do not clean it away for presentation.
4. `Raw Data`: source-level observations or stable pointers when raw volume belongs outside the
   deliverables. Here this is `data/raw/`.
5. `Exclusions`: every exclusion and its evidence-bearing reason. Here this is `data/exclusions.csv`.

## Status vocabulary

- `collecting`: the frozen contract exists and authorized collection is in progress.
- `validating`: intended collection finished, but semantic, coverage, or reconciliation gates
  remain open.
- `complete`: all required IDs and fields reconcile, headline-sensitive evidence received the
  required review, and reader artifacts match the approved matrix.
- `partial`: useful bounded evidence exists, but enumerated missing coverage or unresolved
  discrepancies prevent a complete-study claim.
- `blocked`: an authorization, access, licence, source, or decision dependency prevents useful
  progress without external change.

Never map `HTTP 200`, `script exited 0`, `the files exist`, or `rows were collected` directly to
`complete`.
