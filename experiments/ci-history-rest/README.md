# SDK CI history: integration only, no demonstrated work reduction

This standalone experiment illustrates an HTTP enrichment handoff beside the
existing CI Quality Investigator. It does **not** replace a collector, change a
workflow, ship a .NET API, or demonstrate a decision benefit. No default or
production path imports this example.

## Problem and existing seam

The investigator needs original failure evidence even when a history index
reports test/build membership. The existing
[`FailureEvidenceCollector.collectRelatedFailureEvidence`](../../.github/ci-quality-monitor/failure-evidence-collector.mjs)
selects bounded related failed builds, reads timelines, gathers Helix
observations, and preserves unavailable evidence. `collectFailureEvidence`
then uses those summaries in the unchanged
[`applyKbeRecurrence`](../../.github/ci-quality-monitor/collector-policy.mjs)
policy and combines task, pipeline, test and related evidence.

The closed spike used
[SDK source `2820e0c`](https://github.com/dotnet/sdk/blob/2820e0cc2650973c4679643141780f241416936a/.github/ci-quality-monitor/failure-evidence-collector.mjs).
This new example imports the collector in this checkout, calls the original
related collection through `super`, and adds only a separate membership
annotation. It does not copy the old collector override or wire a new helper
into the workflow. Original ordering, bounds, classification, fingerprints,
recurrence, issue policy and all collection remain outside the history seam.

An indexed candidate agrees only when an original test observation has the
same test name, outcome, Helix job and friendly work-item name. This is
**limited evidence agreement**, not validation of the full raw identity,
numeric test-run/result/work-item IDs or physical work-item name. Raw references
retain `referenceVerification: notChecked`. Missing or unverified membership
requires the original path, never an inferred pass.

## Run from a clean checkout

Prerequisites: Node.js 20+ and Python 3.10+ on Linux/macOS. No npm install,
.NET build, organizational credentials, Azure CLI, GitHub/Helix/Kusto calls
or external service are used by the demo or tests.

The one shared client, contract and fixture service live in
[PureWeen/aspnetcore#75](https://github.com/PureWeen/aspnetcore/pull/75), at
immutable commit
[`73fa66c082718e44624f5e949ac4583096d8525c`](https://github.com/PureWeen/aspnetcore/tree/73fa66c082718e44624f5e949ac4583096d8525c/experiments/ci-history-rest).
From the SDK checkout root, obtain that public checkout separately before going
offline:

```sh
git clone https://github.com/PureWeen/aspnetcore.git ../shared-aspnetcore
git -C ../shared-aspnetcore checkout --detach 73fa66c082718e44624f5e949ac4583096d8525c
```

From the SDK checkout, set `SHARED_ROOT` to that checkout's
`experiments/ci-history-rest` directory, using an explicit path:

```sh
SHARED_ROOT="../shared-aspnetcore/experiments/ci-history-rest"
node experiments/ci-history-rest/demo.mjs --shared-root "$SHARED_ROOT"
node experiments/ci-history-rest/demo.mjs --shared-root "$SHARED_ROOT" --scenario empty-index
node experiments/ci-history-rest/test.mjs --shared-root "$SHARED_ROOT"
```

Adjust the example path to wherever you placed the shared checkout. The demo
does not discover personal paths or download dependencies. The contract's
SHA-256 must remain
`a3f63bb1d6d11455ca7fe569431051cfac88bd0427752247b5cd8962e9e7fe7e`;
the Node bridge checks it, and does not carry a second contract or transport.

Node invokes the canonical `python3 -B demo.py` JSON bridge, which starts a real
HTTP listener on an ephemeral `127.0.0.1` port, creates a temporary local token,
validates the response, closes its listener and removes its token. Node owns
and removes only its temporary fixture directory. No source-network clients
are instantiated: the original collector receives synthetic in-memory Azure
and Helix interfaces. The nine recorded calls are **synthetic interface
invocations**, not HTTP requests or measurements of original source cost.
The empty timelines and fabricated observations do not exercise TRX parsing.

The success output has `dossierUnchanged: true`, `collectionUnchanged: true`
and `historyStatus: complete-query-unknown-ingestion`. Build 710002 agrees,
710003 has a mismatched job and needs original evidence, and 710004 is absent
from the index and still needs original evidence. The `empty-index` scenario
explicitly suppresses all groups **after** validated HTTP consumption. It is
a synthetic control, not a claim about a service response or a replay of the
eight historical dossiers. Both runs keep identical original dossiers and
ordered collection calls.

To exercise failure, run:

```sh
node experiments/ci-history-rest/demo.mjs --shared-root "$SHARED_ROOT" --scenario unavailable
```

This intentionally exits 1, emits `historyStatus: incomplete` with the bridge
error, and retains original collection. `partial` and `invalid` exercise the
other atomic service failures. None become successful empty history.
`queryCompleteness: complete` does not mean ingestion complete;
`dataCompleteness` is `unknown` and `snapshotConsistency` is `notGuaranteed`.
The Node tests are a new synthetic suite, not the old 333-request/338-check
acceptance suite or the historical 14 policy checks.

## Observed negative result from the closed spike

These are retained historical findings, **not measurements from this demo**:

| Observation | Result |
| --- | --- |
| Original window | 20 main builds at the pinned investigator source |
| Original output | Eight byte-identical dossiers; 14 policy checks passed |
| Three actual index queries | 1 / 0 / 2 groups; six of seven original memberships found |
| Missing membership | A verbosity failure required original TRX evidence |
| Suppressing every returned group | Identical output and all 233 logical GETs / 52 unique source requests in the same order |
| Demonstrated eliminated source work | **Zero** |

Replay `networkRequests=0` describes retained-evidence replay, not savings.
SDK demonstrated HTTP integration and evidence agreement, not collector
substitution, work reduction or a decision benefit. The index adds work
without removing the original evidence obligations in this implementation.

All four final consumers passed one whole retained-source HTTP replay.
Successful live evidence consists of component checks; two final whole-live
attempts failed with dependency 503s. There was no successful final whole-live
invocation. Production authentication, hosting, SLOs, ingestion completeness
and full collector substitution remain unproved. The historical fixture-source
path/hash bookkeeping gap remains unsupported. Older receipts have not been
relabelled as later-code runs, and no private receipts or raw captures are
included here.

## Reviewer decision

Decide whether this limited enrichment seam is worth pursuing given that it
removed no original SDK work and changed no decisions. This draft asks for
review of integration boundaries and failure semantics, not deployment,
policy changes, new live evidence collection or an adoption claim.
