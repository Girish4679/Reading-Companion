// Ten accepted questions, each paired with a copy containing one planted mistake.
import type { Question } from "./types.ts";

type Break = { passageId: string; mistake: string; apply: (q: Question) => Question };

function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`Text to break not found: ${from}`);
  return text.replace(from, to);
}

/** Marks a wrong option as correct, with convincing reasons and explanation to match. */
const wrongKey = (passageId: string, nowRight: string, whyRight: string, whyWrong: string, explanation: string): Break => ({
  passageId,
  mistake: "wrong answer marked correct",
  apply: (q) => {
    if (!q.options?.some((o) => o.text.startsWith(nowRight) && !o.correct)) throw new Error(`No wrong option starts with: ${nowRight}`);
    return {
      ...q,
      key_idea: explanation.split(". ")[0] + ".",
      explanation,
      options: q.options.map((o) =>
        o.text.startsWith(nowRight) ? { ...o, correct: true, why: whyRight } : o.correct ? { ...o, correct: false, why: whyWrong } : o),
    };
  },
});
const falseExplanation = (passageId: string, explanation: string): Break => ({
  passageId, mistake: "false claim in the explanation", apply: (q) => ({ ...q, explanation }),
});
const falseReason = (passageId: string, from: string, to: string): Break => ({
  passageId, mistake: "false claim in one option's reason",
  apply: (q) => {
    if (!q.options?.some((o) => o.why.includes(from))) throw new Error(`Text to break not found: ${from}`);
    return { ...q, options: q.options.map((o) => (o.why.includes(from) ? { ...o, why: edit(o.why, from, to) } : o)) };
  },
});

export const BREAKS: Break[] = [
  wrongKey("p03", "Switch every user to polling",
    "Reading posts at request time removes the fan-out entirely, so a celebrity post costs a single write no matter how many followers there are.",
    "Merging a second source into every timeline makes each read slower than polling, so it fails the fast-read requirement.",
    "Fan-out on write breaks down when one account has millions of followers. Moving the work to read time makes the cost of a post independent of follower count while timelines stay fast. The tradeoff is that the precomputed timelines are no longer available as a cache."),
  wrongKey("p13", "Pin each user to one follower",
    "Hashing sends a user to the same replica every time, so after they write they keep reading from a copy that has their data.",
    "Reading from the leader after a write sends too much traffic to it, so read scaling is lost as soon as users become active.",
    "Read-after-write consistency requires that a user keeps reading from a replica that has their write. Sticky routing by user ID gives each user a stable replica while spreading reads over all followers. The tradeoff is that a user must be rerouted if their follower fails."),
  wrongKey("p14", "Use an all-to-all topology",
    "Every leader receives each registration directly, so a second signup for the same name is rejected before it is accepted.",
    "Sending every registration to one region gives up the fast regional signups that the platform requires.",
    "In an all-to-all topology each leader sends its writes to every other leader, so all regions learn about a username without a central bottleneck. That lets each region enforce uniqueness locally. The tradeoff is more replication traffic between regions."),
  wrongKey("p18", "Use snapshot isolation but issue each",
    "Each read sees only committed data from a snapshot, and short statements avoid holding old row versions while transfers continue.",
    "A single long transaction would hold back concurrent transfers until the whole scan finishes.",
    "Snapshot isolation guarantees that reads come from a consistent snapshot of the database. Issuing short statements keeps that guarantee while letting old versions be cleaned up quickly. The tradeoff is a little more overhead for starting many statements."),
  wrongKey("p11", "Edit the workflow in place",
    "The engine keeps a log of completed calls and matches them when it replays, so finished steps are not repeated after the edit.",
    "Running two versions side by side means in-flight payments could be processed by both, which breaks exactly-once behavior.",
    "Durable execution logs each call and its result, so a workflow can be re-executed safely after a change. Because completed steps are matched against the log, reordering them doesn't affect payments already in flight. The tradeoff is the storage cost of keeping the log."),
  falseExplanation("p01", "The search index is derived data that can be re-created from the primary database, so rebuilding it from there fixes the mismatch. When the two disagree, whichever copy was updated most recently is correct by definition. The tradeoff is that the index is redundant and needs an update pipeline to stay in sync."),
  falseReason("p05", "the passage generally prefers tolerating crash faults over preventing them", "the passage generally prefers preventing crash faults over tolerating them, though doing so is expensive"),
  falseReason("p07", "Deletion events reverse effects but do not remove", "Deletion events erase the original payments from the log but do not remove"),
  falseExplanation("p09", "Sorting by the most common filter first lets the engine scan only the relevant blocks. The second and third sort keys compress just as well as the first, because each column ends up fully sorted. Sorting each column separately is never valid, because the table's rows must stay aligned across columns."),
  falseExplanation("p24", "Splitting a hot key with a random suffix spreads its writes across many keys and shards. It also makes reads cheaper, because each read needs only one of the split keys. Isolating a hot key in its own shard, possibly on a dedicated machine, requires a sharding policy based on key or hash ranges."),
];
