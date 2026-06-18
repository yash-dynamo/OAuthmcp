/**
 * Place a test order via MCP at localhost:3100 (no ngrok).
 * Usage: bun scripts/test-local-mcp-order.ts
 */
import { readFileSync } from "node:fs";

const MCP_URL = process.env.MCP_URL ?? "http://localhost:3100";
const mcpJson = JSON.parse(readFileSync("/home/yash/.cursor/mcp.json", "utf-8"));
const headers = mcpJson.mcpServers.hotstuff.headers as Record<string, string>;

async function openSession(): Promise<{ sessionId: string; messagesUrl: string }> {
  const res = await fetch(`${MCP_URL}/sse`, {
    headers: {
      "x-hotstuff-account-address": headers["x-hotstuff-account-address"],
      "x-hotstuff-agent-private-key": headers["x-hotstuff-agent-private-key"],
      Accept: "text/event-stream",
    },
  });
  if (!res.ok || !res.body) throw new Error(`SSE failed: ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) throw new Error("SSE closed before endpoint event");
    buf += decoder.decode(value, { stream: true });

    const match = buf.match(/data: (\S+)/);
    if (match) {
      const messagesPath = match[1];
      const u = new URL(messagesPath, MCP_URL);
      return { sessionId: u.searchParams.get("sessionId")!, messagesUrl: u.toString() };
    }
  }
}

async function post(sessionId: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${MCP_URL}/messages?sessionId=${sessionId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`POST failed: ${res.status} ${await res.text()}`);
  return res.json().catch(() => ({}));
}

async function main() {
  console.log(`Connecting to ${MCP_URL}/sse ...`);
  const { sessionId } = await openSession();
  console.log(`Session: ${sessionId}`);

  await post(sessionId, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test-local-mcp", version: "0.1.0" },
    },
  });

  await post(sessionId, { jsonrpc: "2.0", method: "notifications/initialized" });

  const callRes = await post(sessionId, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "execute_order",
      arguments: {
        accountAddress: headers["x-hotstuff-account-address"],
        orders: [{
          instrumentId: 3,
          side: "b",
          positionSide: "BOTH",
          price: "68.67",
          size: "0.15",
          isMarket: true,
          tif: "GTC",
          ro: false,
          po: false,
          triggerPx: "",
          tpsl: "",
          grouping: "position",
        }],
      },
    },
  });

  console.log("execute_order response:", JSON.stringify(callRes, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
