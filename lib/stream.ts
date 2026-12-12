// Turn an async generator of events into a newline-delimited JSON streaming Response.
// When the client goes away (tab closed, Stop pressed), the generator is closed too: no more Olostep or
// LLM calls are started for nobody, and its `finally` blocks run (trace saved, the user's run lock released).
// Routes run with maxDuration = 300 s: past that the platform kills the function mid-stream, with no error event
// and no trace. So the stream ends itself a little before, with an error the client shows (a strategy run's
// Try again then resumes from its last checkpoint).
export const TIME_LIMIT_MESSAGE = 'The run hit the 5-minute time limit. Try again to pick up where it stopped.';

export function ndjson<T>(run: () => AsyncGenerator<T>, onError: (message: string) => T, budgetMs = Number(process.env.STREAM_BUDGET_MS ?? 280_000)): Response {
  const encoder = new TextEncoder();
  let it: AsyncGenerator<T> | null = null;
  let cancelled = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: T) => { if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(e) + '\n')); };
      try {
        it = run();
        const deadline = Date.now() + budgetMs;
        while (!cancelled) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const late = new Promise<'late'>((res) => { timer = setTimeout(res, Math.max(0, deadline - Date.now()), 'late'); });
          const r = await Promise.race([it.next(), late]).finally(() => clearTimeout(timer));
          if (r === 'late') {
            send(onError(TIME_LIMIT_MESSAGE));
            it.return(undefined as any).catch(() => {}); // stops at its next await point
            break;
          }
          if (r.done) break;
          send(r.value);
        }
      } catch (e: any) {
        console.error('[stream] run failed:', e);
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
