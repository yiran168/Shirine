import { liveThreadFor } from "./content-lifecycle";
import { workLifetime } from "../../../shared/workbench";
import { stalledAfter } from "./workbench-data";
import { reviewWhere } from "./workbench-records";

// Only the newest job for this queue item can supply a recommendation or
// block a new request. A restored or canceled item stays with a human.
const latest = `LEFT JOIN workbench_jobs suggestion ON suggestion.id=(
    SELECT id FROM workbench_jobs WHERE kind='queue' AND target_id=c.id ORDER BY id DESC LIMIT 1)`;
const version = "(SELECT version FROM workbench_rules WHERE id=1)";
const current = `suggestion.version=${version}
    AND (suggestion.state='skipped' OR (suggestion.state='ready' AND suggestion.created_at>unixepoch()-${workLifetime}))`;
export const adviceJoin = latest + " AND " + current;

// The read-only counter can run before status() cleans up stalled jobs.
// Use the same time boundaries as expireJobs, including for retry counts.
const eligible = `(${reviewWhere("queue")}) AND (suggestion.id IS NULL OR
    (suggestion.state='running' AND suggestion.created_at<=unixepoch()-${stalledAfter}) OR
    (suggestion.state NOT IN ('running','restored','canceled') AND
      (suggestion.version<>${version} OR suggestion.state IN ('failed','expired') OR
        (suggestion.state='ready' AND suggestion.created_at<=unixepoch()-${workLifetime}))))`;

export function reviewCounts(db:D1Database,target:string) {
  const query=db.prepare(`SELECT count(*) FILTER (WHERE ${eligible}) AS eligible,
      count(*) FILTER (WHERE ${liveThreadFor()} AND suggestion.action='remove' AND ${current}) AS flagged
    FROM discussion_queue c ${latest} ${target ? "WHERE c.thread_key=?" : ""}`);
  return target ? query.bind(target) : query;
}

export function reviewCandidates(db:D1Database,target:string,through:number,versionId:number) {
  return db.prepare(`SELECT c.id,coalesce(suggestion.id,0) prior FROM discussion_queue c ${latest}
    WHERE c.id<=? ${target ? "AND c.thread_key=?" : ""} AND ${version}=? AND ${eligible}
    ORDER BY c.id DESC LIMIT 2`)
    .bind(through,...(target ? [target] : []),versionId).all<{id:number;prior:number}>();
}
