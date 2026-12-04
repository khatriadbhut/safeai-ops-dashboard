/** Abort is a resource saving measure; request IDs also protect against non-cooperative transports. */
export function createApi(fetcher = globalThis.fetch) {
  let requestId = 0;
  let controller;
  function invalidate() { requestId += 1; controller?.abort(); }
  return {
    invalidate,
    async load(state) {
      invalidate();
      const id = requestId;
      controller = new AbortController();
      const params = new URLSearchParams();
      for (const key of ['q', 'service', 'from', 'to']) if (state[key]) params.set(key, state[key]);
      try {
        const response = await fetcher(`/api/view?${params}`, { signal: controller.signal });
        const body = await response.json();
        if (id !== requestId) return undefined;
        if (!response.ok) throw Object.assign(new Error(body.error || `HTTP ${response.status}`), { status: response.status });
        return body;
      } catch (error) {
        if (id !== requestId || error.name === 'AbortError') return undefined;
        throw error;
      }
    },
  };
}
