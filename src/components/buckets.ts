import type { Bucket } from "@/lib/engine/types";

export const BUCKET_ORDER: Bucket[] = ["matched", "matched_diff", "grouped", "review", "only_a", "only_b"];

export const BUCKET_STYLE: Record<Bucket, { dot: string; soft: string; text: string; ring: string }> = {
  matched: { dot: "bg-b-matched", soft: "bg-b-matched-soft", text: "text-b-matched", ring: "ring-b-matched" },
  matched_diff: { dot: "bg-b-diff", soft: "bg-b-diff-soft", text: "text-b-diff", ring: "ring-b-diff" },
  grouped: { dot: "bg-b-grouped", soft: "bg-b-grouped-soft", text: "text-b-grouped", ring: "ring-b-grouped" },
  review: { dot: "bg-b-review", soft: "bg-b-review-soft", text: "text-b-review", ring: "ring-b-review" },
  only_a: { dot: "bg-b-only-a", soft: "bg-b-only-a-soft", text: "text-b-only-a", ring: "ring-b-only-a" },
  only_b: { dot: "bg-b-only-b", soft: "bg-b-only-b-soft", text: "text-b-only-b", ring: "ring-b-only-b" },
};

export function bucketLabel(b: Bucket, labelA: string, labelB: string): string {
  switch (b) {
    case "matched":
      return "Matched";
    case "matched_diff":
      return "Matched, with differences";
    case "grouped":
      return "Adds up (grouped)";
    case "review":
      return "Needs review";
    case "only_a":
      return `Only in ${labelA}`;
    case "only_b":
      return `Only in ${labelB}`;
  }
}

export function bucketHelp(b: Bucket, labelA: string, labelB: string): string {
  switch (b) {
    case "matched":
      return "Paired, and every compared column agrees. Unmatch a pair if it is wrong.";
    case "matched_diff":
      return "Paired, but some compared values differ. The differences are highlighted.";
    case "grouped":
      return "Several rows on one side add up to one row on the other.";
    case "review":
      return "Plausible pairs that need your decision. Accept with A, reject with R.";
    case "only_a":
      return `Rows in ${labelA} with no partner in ${labelB}. Select rows here and in the other list to match them by hand.`;
    case "only_b":
      return `Rows in ${labelB} with no partner in ${labelA}. Select rows here and in the other list to match them by hand.`;
  }
}
