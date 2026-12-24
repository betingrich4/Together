import { createFileRoute } from "@tanstack/react-router";

// Same-origin stream proxy: the page never links to or loads the upstream
// movie host directly. Every byte of the MP4/HLS stream for the room's
// chosen movie flows through this route instead.
export const Route = createFileRoute("/api/stream")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleStreamProxyRequest } = await import("@/lib/stream-proxy");
        return handleStreamProxyRequest(request);
      },
    },
  },
});
