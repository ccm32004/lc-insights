/**
 * NeetCode-style categories built from LeetCode's official tags.
 *
 * LeetCode tags are fine-grained (92 on your problems today, many used once).
 * These groups are what the dashboard and recommendations work with.
 * Edit the lists below to move tags around; names must match LeetCode exactly
 * (e.g. "Union-Find", "Graph Theory", "Heap (Priority Queue)").
 *
 * Rules:
 *   - A problem joins every category whose tag list shares a tag with it.
 *   - Within one category a problem counts once, however many tags match.
 *   - The fallback category (Arrays & Hashing) only gets problems that matched
 *     nothing else. Otherwise the Array tag, which is on most problems, would
 *     put nearly everything there.
 *   - Tags in no list (Manacher, Design, Depth-First Search, …) do not create
 *     a category. DFS/BFS are left out on purpose: almost every tree problem
 *     carries them, so they would drag trees into Graphs.
 *
 * Not representable from tags: Intervals, and 1-D vs 2-D DP.
 */

export type Category = {
  name: string;
  tags: string[];
};

/** Fallback category; see the rules above. */
export const FALLBACK_CATEGORY: Category = {
  name: "Arrays & Hashing",
  tags: ["Array", "Hash Table", "String", "Prefix Sum", "Counting"],
};

/** Specific categories, in NeetCode roadmap order. */
export const SPECIFIC_CATEGORIES: Category[] = [
  { name: "Two Pointers", tags: ["Two Pointers"] },
  { name: "Sliding Window", tags: ["Sliding Window", "Monotonic Queue"] },
  { name: "Stack", tags: ["Stack", "Monotonic Stack"] },
  { name: "Binary Search", tags: ["Binary Search"] },
  {
    name: "Linked List",
    tags: ["Linked List", "Doubly-Linked List", "Floyd's Cycle Finding Algorithm"],
  },
  { name: "Trees", tags: ["Tree", "Binary Tree", "Binary Search Tree"] },
  { name: "Heap / Priority Queue", tags: ["Heap (Priority Queue)"] },
  { name: "Backtracking", tags: ["Backtracking"] },
  { name: "Tries", tags: ["Trie"] },
  {
    name: "Graphs",
    tags: ["Graph Theory", "Union-Find", "Topological Sort", "Bidirectional Search"],
  },
  {
    name: "Advanced Graphs",
    tags: [
      "Shortest Path",
      "Dijkstra's Algorithm",
      "Bellman–Ford Algorithm",
      "Floyd–Warshall Algorithm",
      "Eulerian Path",
      "Eulerian Circuit",
    ],
  },
  { name: "Dynamic Programming", tags: ["Dynamic Programming", "Memoization"] },
  { name: "Greedy", tags: ["Greedy"] },
  { name: "Math & Geometry", tags: ["Math", "Geometry"] },
  { name: "Bit Manipulation", tags: ["Bit Manipulation", "Bitmask"] },
  { name: "Matrix", tags: ["Matrix"] },
];

/** Every category name in display order: fallback first, like NeetCode. */
export const CATEGORY_NAMES: string[] = [
  FALLBACK_CATEGORY.name,
  ...SPECIFIC_CATEGORIES.map((c) => c.name),
];

/**
 * Which categories a problem belongs to, given its official tags.
 *
 * Example: ["Array", "Sliding Window", "String"] → ["Sliding Window"]
 *   (Arrays & Hashing is skipped because a specific category matched).
 * Example: ["Array", "Hash Table"] → ["Arrays & Hashing"]
 * Example: ["Manacher"] → []
 */
export function categoriesForTags(tags: string[]): string[] {
  const has = new Set(tags);
  const matched = SPECIFIC_CATEGORIES.filter((c) =>
    c.tags.some((t) => has.has(t))
  ).map((c) => c.name);

  if (matched.length > 0) {
    return matched;
  }

  if (FALLBACK_CATEGORY.tags.some((t) => has.has(t))) {
    return [FALLBACK_CATEGORY.name];
  }

  return [];
}
