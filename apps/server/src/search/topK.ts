/// Picks the k highest scoring documents without sorting all of them. A min
/// heap holds the best k seen so far with the weakest on top, so each new
/// candidate is compared with that one in O(1) and inserted in O(log k).
/// For n candidates that is O(n log k) instead of O(n log n) for a full sort.
///
/// Ties break on the lower document number, so results never depend on the
/// order candidates happen to arrive in.

export interface Ranked {
  doc: number
  score: number
}

/// true when a should rank below b
function worse(a: Ranked, b: Ranked): boolean {
  if (a.score !== b.score) {
    return a.score < b.score
  }
  return a.doc > b.doc
}

function siftUp(heap: Ranked[], index: number): void {
  let i = index
  while (i > 0) {
    const parent = (i - 1) >> 1
    const child = heap[i] as Ranked
    const up = heap[parent] as Ranked
    if (!worse(child, up)) {
      break
    }
    heap[i] = up
    heap[parent] = child
    i = parent
  }
}

function siftDown(heap: Ranked[], index: number): void {
  let i = index
  const n = heap.length
  while (true) {
    const left = 2 * i + 1
    const right = left + 1
    let weakest = i
    if (left < n && worse(heap[left] as Ranked, heap[weakest] as Ranked)) {
      weakest = left
    }
    if (right < n && worse(heap[right] as Ranked, heap[weakest] as Ranked)) {
      weakest = right
    }
    if (weakest === i) {
      return
    }
    const a = heap[i] as Ranked
    heap[i] = heap[weakest] as Ranked
    heap[weakest] = a
    i = weakest
  }
}

/// docs lists the candidate document numbers, scores holds every document's
/// score by number. Returns the best k, best first.
export function topK(docs: Iterable<number>, scores: ArrayLike<number>, k: number): Ranked[] {
  if (k <= 0) {
    return []
  }
  const heap: Ranked[] = []
  for (const doc of docs) {
    const candidate: Ranked = { doc, score: scores[doc] ?? 0 }
    if (heap.length < k) {
      heap.push(candidate)
      siftUp(heap, heap.length - 1)
    } else if (worse(heap[0] as Ranked, candidate)) {
      heap[0] = candidate
      siftDown(heap, 0)
    }
  }

  /// Emptying the heap gives the weakest first, so fill from the back
  const result: Ranked[] = new Array<Ranked>(heap.length)
  for (let i = heap.length - 1; i >= 0; i--) {
    result[i] = heap[0] as Ranked
    const last = heap.pop() as Ranked
    if (heap.length > 0) {
      heap[0] = last
      siftDown(heap, 0)
    }
  }
  return result
}