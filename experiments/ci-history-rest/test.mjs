// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

import assert from "node:assert/strict";
import {execFileSync, spawnSync} from "node:child_process";
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {queryHistory} from "./adapter.mjs";
import {collectSynthetic, runDemo} from "./demo.mjs";

const {values} = parseArgs({options: {"shared-root": {type: "string"}}});
assert.ok(values["shared-root"], "Pass --shared-root pointing to the pinned shared demo directory.");
const sharedRoot = path.resolve(values["shared-root"]);
const root = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(root, "fixture.json");
const queryPath = path.join(root, "query.json");
const history = queryHistory(sharedRoot, fixturePath, queryPath);

test("the canonical HTTP bridge returns case membership and explicit unknowns", () =>
{
    assert.equal(history.repository, "dotnet/sdk");
    assert.equal(history.queryCompleteness, "complete");
    assert.equal(history.dataCompleteness, "unknown");
    assert.equal(history.identityVerification, "notChecked");
    assert.equal(history.snapshotConsistency, "notGuaranteed");
    assert.equal(history.groups.length, 1);
    assert.deepEqual(history.groups[0].matchingBuildIds, [710002, 710003]);
    assert.deepEqual(history.notObservedBuildIds, [710001, 710004]);
});

test("agreement retains raw references without claiming numeric or physical verification", async () =>
{
    const {decisions} = await collectSynthetic(history);
    const candidate = decisions[0].indexedCandidates[0];
    assert.equal(candidate.disposition, "original-observation-agrees");
    assert.equal(candidate.reference.testRunId, 810002);
    assert.equal(candidate.reference.workItemId, 2);
    assert.equal(candidate.reference.workItemName, "synthetic-physical");
    assert.equal(candidate.reference.referenceVerification, "notChecked");
    assert.deepEqual(decisions[0].originalFallbacks, []);
});

test("wrong job is unverified and missing membership still needs original evidence", async () =>
{
    const {decisions} = await collectSynthetic(history);
    assert.equal(decisions[1].indexedCandidates[0].disposition, "unverified-not-a-failure");
    assert.deepEqual(decisions[1].originalFallbacks, ["Example.SdkTests.RoundTrip"]);
    assert.deepEqual(decisions[2].indexedCandidates, []);
    assert.deepEqual(decisions[2].originalFallbacks, ["Example.SdkTests.RoundTrip"]);
});

for (const field of ["testName", "outcome", "workItemFriendlyName"])
{
    test(`a different ${field} never verifies an original observation`, async () =>
    {
        const changed = structuredClone(history);
        changed.groups[0].identity[field] = "synthetic-other";
        const {decisions} = await collectSynthetic(changed);
        assert.equal(decisions[0].indexedCandidates[0].disposition, "unverified-not-a-failure");
        assert.deepEqual(decisions[0].originalFallbacks, ["Example.SdkTests.RoundTrip"]);
    });
}

test("missing references do not turn indexed membership into verified evidence", async () =>
{
    const changed = structuredClone(history);
    changed.groups[0].references = [];
    changed.groups[0].hasUnreferencedObservations = true;
    const {decisions} = await collectSynthetic(changed);
    assert.deepEqual(decisions[0].indexedCandidates, []);
    assert.deepEqual(decisions[0].originalFallbacks, ["Example.SdkTests.RoundTrip"]);
});

test("a null reported job cannot agree with original evidence", async () =>
{
    const changed = structuredClone(history);
    changed.groups[0].references[0].helixJobId = null;
    const {decisions} = await collectSynthetic(changed);
    assert.equal(decisions[0].indexedCandidates[0].disposition, "unverified-not-a-failure");
    assert.deepEqual(decisions[0].originalFallbacks, ["Example.SdkTests.RoundTrip"]);
});

test("success and synthetic empty-index control preserve the entire dossier and ordered calls", async () =>
{
    const success = await runDemo(sharedRoot);
    const empty = await runDemo(sharedRoot, "empty-index");
    for (const result of [success, empty])
    {
        assert.equal(result.dossierUnchanged, true);
        assert.equal(result.collectionUnchanged, true);
        assert.equal(result.original.sourceCalls.length, 9);
        assert.deepEqual(result.annotated.dossier, result.original.dossier);
        assert.deepEqual(result.annotated.sourceCalls, result.original.sourceCalls);
        assert.deepEqual(result.annotated.dossier.issueCandidates[0].kbe,
            result.original.dossier.issueCandidates[0].kbe);
    }
    assert.deepEqual(success.annotated.dossier, empty.annotated.dossier);
    assert.deepEqual(success.annotated.sourceCalls, empty.annotated.sourceCalls);
    assert.match(empty.control, /Synthetic suppression/);
    assert.deepEqual(empty.notObservedBuildIds, [710001, 710002, 710003, 710004]);
    assert.ok(empty.annotated.decisions.every(decision => decision.indexedCandidates.length === 0));
});

for (const scenario of ["partial", "invalid", "unavailable"])
{
    test(`${scenario} service responses are incomplete, never successful empty history`, async () =>
    {
        const result = await runDemo(sharedRoot, scenario);
        assert.equal(result.historyStatus, "incomplete");
        assert.match(result.error, /Shared HTTP bridge failed/);
        assert.equal(result.notObservedBuildIds, null);
        assert.equal(result.dossierUnchanged, true);
        assert.equal(result.collectionUnchanged, true);
        assert.ok(result.annotated.decisions.every(decision => decision.historyStatus === "incomplete"));
    });
}

test("CLI reports incomplete with nonzero status while retaining original collection", () =>
{
    const child = spawnSync(process.execPath, [
        path.join(root, "demo.mjs"), "--shared-root", sharedRoot, "--scenario", "unavailable"
    ], {encoding: "utf8"});
    assert.equal(child.status, 1);
    const result = JSON.parse(child.stdout);
    assert.equal(result.historyStatus, "incomplete");
    assert.equal(result.collectionUnchanged, true);
});

test("clean CLI invocation needs only the explicit shared root and emits JSON", () =>
{
    const stdout = execFileSync(process.execPath, [
        path.join(root, "demo.mjs"), "--shared-root", sharedRoot
    ], {encoding: "utf8"});
    assert.equal(JSON.parse(stdout).dossierUnchanged, true);
});

test("invalid outcome selection is rejected by the shared validator", () =>
{
    const temporary = mkdtempSync(path.join(tmpdir(), "sdk-history-test-"));
    try
    {
        const invalidQuery = path.join(temporary, "query.json");
        writeFileSync(invalidQuery, JSON.stringify({
            ...JSON.parse(readFileSync(queryPath, "utf8")), outcome: "Failed"
        }));
        assert.throws(() => queryHistory(sharedRoot, fixturePath, invalidQuery), /Shared HTTP bridge failed/);
    } finally
    {
        rmSync(temporary, {recursive: true});
    }
});

test("a different contract is rejected before starting the shared bridge", () =>
{
    const temporary = mkdtempSync(path.join(tmpdir(), "sdk-history-contract-"));
    try
    {
        writeFileSync(path.join(temporary, "openapi.json"), "{}");
        assert.throws(() => queryHistory(temporary, fixturePath, queryPath), /contract hash differs/);
    } finally
    {
        rmSync(temporary, {recursive: true});
    }
});
