// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

import {isDeepStrictEqual, parseArgs} from "node:util";
import {fileURLToPath} from "node:url";
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {FailureEvidenceCollector} from "../../.github/ci-quality-monitor/failure-evidence-collector.mjs";
import {HistoryAnnotatedCollector, HistoryIncomplete, queryHistory} from "./adapter.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));

export function collectSynthetic(history, annotated = true)
{
    const sourceCalls = [];
    const decisions = [];
    const builds = [710001, 710002, 710003, 710004].map(id => ({
        id, result: "failed", sourceBranch: "refs/heads/main",
        sourceVersion: `synthetic-commit-${id}`, validationResults: []
    }));
    let currentBuildId;
    const azure = {
        getTimeline: async buildId =>
        {
            sourceCalls.push({method: "getTimeline", buildId});
            currentBuildId = buildId;
            return {records: []};
        },
        getTestFailures: async buildId =>
        {
            sourceCalls.push({method: "getTestFailures", buildId});
            return [];
        }
    };
    const helix = {
        collectObservations: async (_failures, limit) =>
        {
            sourceCalls.push({method: "collectObservations", buildId: currentBuildId, limit});
            return [{
                kind: "test", component: "Example.SdkTests.RoundTrip", outcome: "Failed",
                phase: "test-execution", failureType: "test-assertion",
                mechanism: "Invented assertion failure", mechanismFingerprint: "synthetic-assertion",
                fingerprint: `synthetic-${currentBuildId}`, actionable: true,
                jobId: `synthetic-job-${currentBuildId}`, workItem: "synthetic-friendly",
                kbe: {eligible: false}
            }];
        }
    };
    const collector = annotated
        ? new HistoryAnnotatedCollector(() => azure, helix, history, decisions)
        : new FailureEvidenceCollector(() => azure, helix);
    return collector.collectFailureEvidence({repository: "dotnet/sdk"}, builds[0], builds)
        .then(dossier => ({dossier, sourceCalls, decisions}));
}

export async function runDemo(sharedRoot, scenario = "success")
{
    if (!["success", "empty-index", "partial", "invalid", "unavailable"].includes(scenario))
    {
        throw new Error("Unknown synthetic scenario.");
    }
    const temporary = mkdtempSync(path.join(tmpdir(), "sdk-history-demo-"));
    try
    {
        const fixture = JSON.parse(readFileSync(path.join(root, "fixture.json"), "utf8"));
        if (["partial", "invalid", "unavailable"].includes(scenario))
        {
            fixture.fault = {kind: scenario};
        }
        const fixturePath = path.join(temporary, "fixture.json");
        writeFileSync(fixturePath, JSON.stringify(fixture));
        let history = null;
        let error = null;
        try
        {
            history = queryHistory(sharedRoot, fixturePath, path.join(root, "query.json"));
        } catch (failure)
        {
            if (!(failure instanceof HistoryIncomplete)) throw failure;
            error = failure.message;
        }
        if (scenario === "empty-index" && history !== null)
        {
            history = {...history, groups: [], notObservedBuildIds: [...history.query.buildIds]};
        }
        const original = await collectSynthetic(null, false);
        const annotated = await collectSynthetic(history);
        return {
            synthetic: true,
            scenario,
            control: scenario === "empty-index" ? "Synthetic suppression after validated HTTP consumption" : null,
            historyStatus: history === null ? "incomplete" : "complete-query-unknown-ingestion",
            error,
            notObservedBuildIds: history?.notObservedBuildIds ?? null,
            dossierUnchanged: isDeepStrictEqual(original.dossier, annotated.dossier),
            collectionUnchanged: isDeepStrictEqual(original.sourceCalls, annotated.sourceCalls),
            original,
            annotated
        };
    } finally
    {
        rmSync(temporary, {recursive: true});
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
{
    const {values} = parseArgs({
        options: {"shared-root": {type: "string"}, scenario: {type: "string", default: "success"}}
    });
    if (!values["shared-root"]) throw new Error("Usage: node demo.mjs --shared-root PATH [--scenario NAME]");
    const result = await runDemo(path.resolve(values["shared-root"]), values.scenario);
    console.log(JSON.stringify(result, null, 2));
    if (result.historyStatus === "incomplete" || !result.dossierUnchanged || !result.collectionUnchanged)
    {
        process.exitCode = 1;
    }
}
