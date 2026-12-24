import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";

// Same-origin WebSocket endpoint for a room. The room code in the URL is
// hashed into a Durable Object name, so every browser that connects with
// the same code lands in the same DO instance.
export const Route = createFileRoute("/api/room/$roomId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const upgradeHeader = request.headers.get("Upgrade");
        if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
          return new Response("Expected Upgrade: websocket", { status: 426 });
        }
        const code = params.roomId.trim().toUpperCase();
        if (!/^[A-Z0-9]{3,12}$/.test(code)) {
          return new Response("Invalid room code", { status: 400 });
        }
        const id = env.ROOMS.idFromName(code);
        const stub = env.ROOMS.get(id);
        return stub.fetch(request);
      },
    },
  },
});
