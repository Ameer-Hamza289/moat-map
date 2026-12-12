// Turn an async generator of events into a newline-delimited JSON streaming Response.
export function ndjson<T>(run: () => AsyncGenerator<T>, onError: (message: string) => T): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: T) => controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        for await (const event of run()) send(event);
      } catch (e: any) {
        send(onError(e?.message ?? String(e)));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
  });
}
