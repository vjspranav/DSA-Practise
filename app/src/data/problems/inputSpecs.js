// Typed custom-input description for every problem that has a real custom mode:
//   params: [{ name, type }]   what the widgets show (types: int, long, string, int[], long[], char[], int[][], char[][], tree, list[])
//   layout: ['a', 'b c']       the lines of the text the problem's harness reads (default: one parameter per line)
// src/problems/inputs/model.js turns widget values into exactly the text each harness parses.
// Not listed (text box only): lru-cache, find-median-data-stream, kth-largest-stream, design-twitter, lfu-cache (design classes).

const S = (params, layout, extra = {}) => ({
  params: params.split(',').map(s => {
    const [name, type] = s.trim().split(':')
    return { name, type, ...(extra[name] ?? {}) }
  }),
  ...(layout ? { layout } : {}),
})

export const INPUT_SPECS = {
  // binary search
  'koko-eating-bananas': S('piles:int[],h:int'),
  'aggressive-cows': S('stalls:int[],k:int'),
  'find-peak-element': S('nums:int[]'),
  'search-rotated-sorted-array': S('nums:int[],target:int'),
  'painters-partition': S('boards:int[],k:int'),
  'magic-powder': S('a:long[],b:long[],k:long', ['#a k', 'a', 'b']),
  // greedy
  'fractional-knapsack': S('W:int,values:int[],weights:int[]'),
  'minimum-coins': S('coins:int[],amount:int'),
  'minimum-platforms': S('arrivals:int[],departures:int[]'),
  'candy': S('ratings:int[]'),
  'jump-game': S('nums:int[]'),
  'merge-intervals': S('intervals:int[][]', null, { intervals: { fixedCols: 2 } }),
  'valid-parentheses': S('s:string'),
  // binary trees
  'lca-binary-tree': S('root:tree,p:int,q:int', ['root', 'p q']),
  'burn-binary-tree': S('root:tree,target:int'),
  'morris-traversal': S('root:tree'),
  'children-sum-property': S('root:tree'),
  'zigzag-level-order': S('root:tree'),
  'construct-bt-preorder-inorder': S('preorder:int[],inorder:int[]'),
  'boundary-traversal-bt': S('root:tree'),
  // heap
  'connect-sticks': S('sticks:int[]'),
  'merge-k-sorted-lists': S('lists:list[]'),
  'hand-of-straights': S('hand:int[],groupSize:int'),
  'task-scheduler': S('tasks:char[],n:int'),
  'maximum-sum-combination': S('A:int[],B:int[],k:int'),
  // sliding window
  'binary-subarrays-sum': S('nums:int[],goal:int'),
  'max-cards': S('cardPoints:int[],k:int'),
  'k-distinct-integers': S('nums:int[],k:int'),
  'min-window-subseq': S('s:string,t:string'),
  'fruit-into-baskets': S('fruits:int[]'),
  'count-nice-subarrays': S('nums:int[],k:int'),
  'substrings-all-three-chars': S('s:string'),
  'minimum-window-substring': S('s:string,t:string'),
  // stacks and queues
  'trapping-rain-water': S('height:int[]'),
  'asteroid-collision': S('asteroids:int[]'),
  'celebrity-problem': S('knows:int[][]', null, { knows: { binary: true } }),
  'stock-span': S('prices:int[]'),
  'largest-rectangle-histogram': S('heights:int[]'),
  'sum-subarray-minimums': S('arr:int[]'),
  'maximum-rectangle': S('matrix:char[][]'),
  'next-smaller-element': S('arr:int[]'),
  // bit manipulation
  'power-set-bit': S('nums:int[]'),
  'minimum-bit-flips': S('start:int,goal:int', ['start goal']),
  'print-prime-factors': S('n:int'),
  'count-primes-range': S('L:int,R:int', ['L R']),
  'single-number-i': S('nums:int[]'),
  'xor-range': S('L:int,R:int', ['L R']),
  'single-number-iii': S('nums:int[]'),
  'prime-factorisation': S('n:int'),
}
