export const SESSION_EXPIRED_EVENT = "cumt:session-expired";

let sessionGeneration = 0;

/** Discard late responses belonging to an account that has already changed. */
export function advanceAuthGeneration() {
  sessionGeneration += 1;
}

export async function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const generation = sessionGeneration;
  const response = await fetch(input, init);
  if (generation !== sessionGeneration) throw new DOMException("Account changed", "AbortError");
  if (response.status === 401 && !init?.signal?.aborted) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return response;
}
