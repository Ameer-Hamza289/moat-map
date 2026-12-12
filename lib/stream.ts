// Turn an async generator of events into a newline-delimited JSON streaming Response.
// When the client goes away (tab closed, Stop pressed), the generator is closed too: no more Olostep or
// LLM calls are started for nobody, and its `finally` blocks run (trace saved, the user's run lock released).
export function ndjson<T>(run: () => AsyncGenerator<T>, onError: (message: string) => T): Response {
  const encoder = new TextEncoder();
  let it: AsyncGenerator<T> | null = null;
  let cancelled = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: T) => { if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(e) + '\n')); };
      try {
        it = run();
        for await (const event of it) {
          if (cancelled) break; // leaving the loop calls it.return()
          send(event);
        }
      } catch (e: any) {
        send(onError(e?.message ?? String(e)));
      } finally {
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
      // Ask the generator to finish now; it stops at its next await point.
      it?.return(undefined as any).catch(() => {});
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
  });
}
