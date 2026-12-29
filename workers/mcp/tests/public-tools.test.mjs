import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.js";

test("MCP health is public and read-only", async () => {
  const response = await worker.fetch(new Request("https://mcp.example/ready"), {}, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    service: "public-mcp",
    environment: "production",
    version: "unknown",
    status: "ready",
    readOnly: true
  });
});
