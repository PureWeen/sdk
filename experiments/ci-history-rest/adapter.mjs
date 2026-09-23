// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import path from "node:path";
import {FailureEvidenceCollector} from "../../.github/ci-quality-monitor/failure-evidence-collector.mjs";

const contractHash = "a3f63bb1d6d11455ca7fe569431051cfac88bd0427752247b5cd8962e9e7fe7e";

export class HistoryIncomplete extends Error {}

export function queryHistory(sharedRoot, fixturePath, queryPath)
{
    const hash = createHash("sha256").update(readFileSync(path.join(sharedRoot, "openapi.json"))).digest("hex");
    if (hash !== contractHash)
    {
        throw new HistoryIncomplete("Shared contract hash differs from the approved pin.");
    }
    let stdout;
    try
    {
        stdout = execFileSync("python3", [
            "-B", path.join(sharedRoot, "demo.py"),
            "--fixture", fixturePath, "--repository", "dotnet/sdk", "--query", queryPath
        ], {encoding: "utf8", maxBuffer: 3 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"]});
    } catch (error)
    {
        throw new HistoryIncomplete(
            `Shared HTTP bridge failed: ${error.stderr?.trim() || error.message}`, {cause: error});
    }
    // The one shared bridge owns wire validation, HTTP, token lifetime and listener teardown.
    try
    {
        return JSON.parse(stdout);
    } catch (error)
    {
        throw new HistoryIncomplete("Shared HTTP bridge did not return JSON.", {cause: error});
    }
}

function agrees(candidate, observation)
{
    return observation.kind === "test"
        && candidate.identity.testName === observation.component
        && candidate.identity.outcome === observation.outcome
        && typeof candidate.reference.helixJobId === "string"
        && candidate.reference.helixJobId.length > 0
        && typeof candidate.identity.workItemFriendlyName === "string"
        && candidate.identity.workItemFriendlyName.length > 0
        && candidate.reference.helixJobId === observation.jobId
        && candidate.identity.workItemFriendlyName === observation.workItem;
}

export class HistoryAnnotatedCollector extends FailureEvidenceCollector
{
    constructor(getAzureClient, helix, history, decisions)
    {
        super(getAzureClient, helix);
        this.history = history;
        this.decisions = decisions;
    }

    async collectRelatedFailureEvidence(pipeline, buildId, builds)
    {
        // Never skip, reorder or replace original collection or classification.
        const related = await super.collectRelatedFailureEvidence(pipeline, buildId, builds);
        for (const summary of related)
        {
            const candidates = this.history === null ? [] : this.history.groups.flatMap(group =>
                group.references.filter(reference => reference.buildId === summary.build.id)
                    .map(reference => ({identity: group.identity, reference})));
            const observations = summary.observations ?? [];
            this.decisions.push({
                buildId: summary.build.id,
                historyStatus: this.history === null ? "incomplete" : "complete-query-unknown-ingestion",
                indexedCandidates: candidates.map(candidate => ({
                    ...candidate,
                    disposition: observations.some(observation => agrees(candidate, observation))
                        ? "original-observation-agrees" : "unverified-not-a-failure"
                })),
                originalFallbacks: observations.filter(observation => observation.kind === "test"
                    && !candidates.some(candidate => agrees(candidate, observation)))
                    .map(observation => observation.component),
                originalCollectionRetained: true
            });
        }
        return related;
    }
}
