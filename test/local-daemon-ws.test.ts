import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  resolveLocalDaemonTarget,
  sendLocalDaemonRequest,
} from "../server/local-daemon-ws.ts";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeServerFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len <= 0xffff) headerLen = 4;
  else if (len > 0xffff) headerLen = 10;
  const out = Buffer.allocUnsafe(headerLen + len);
  out[0] = 0x80 | (opcode & 0x0f);
  if (len < 126) {
    out[1] = len;
  } else if (len <= 0xffff) {
    out[1] = 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
  payload.copy(out, headerLen);
  return out;
}

function createMockDaemonWsServer(
  onClientJson: (
    msg: Record<string, unknown>,
    send: (obj: Record<string, unknown>) => void,
    rawSocket: Socket,
  ) => void,
): http.Server {
  const server = http.createServer();
  server.on("upgrade", (req, socket: Socket, head) => {
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.destroy();
      return;
    }
    const accept = createHash("sha1")
      .update(key + WS_GUID)
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    let buf: Buffer<ArrayBufferLike> = head?.length ? Buffer.from(head) : Buffer.alloc(0);
    const send = (obj: Record<string, unknown>) => {
      if (!socket.destroyed) {
        socket.write(encodeServerFrame(0x1, Buffer.from(JSON.stringify(obj), "utf8")));
      }
    };

    const parse = () => {
      while (buf.length >= 2) {
        const op = buf[0]! & 0x0f;
        const masked = (buf[1]! & 0x80) !== 0;
        let len = buf[1]! & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        const mLen = masked ? 4 : 0;
        if (buf.length < off + mLen + len) return;
        const pl = Buffer.from(buf.subarray(off + mLen, off + mLen + len));
        if (masked) {
          const mask = buf.subarray(off, off + 4);
          for (let i = 0; i < len; i++) pl[i] = pl[i]! ^ mask[i & 3]!;
        }
        buf = buf.subarray(off + mLen + len);
        if (op === 0x8) {
          socket.end();
          return;
        }
        if (op === 0x1) {
          onClientJson(JSON.parse(pl.toString("utf8")) as Record<string, unknown>, send, socket);
        }
      }
    };

    socket.on("data", (chunk: Buffer) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      parse();
    });
    if (buf.length) parse();
  });
  return server;
}

describe("Local Paseo daemon IPC (v0.22+ ownerEndpoint) & legacy TCP fallback", () => {
  it("prefers paseo.pid ownerEndpoint over TCP/local-credential and exchanges large payloads over Unix IPC", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "op-ipc-"));
    const sockPath = path.join(tmpDir, "owner.sock");
    const observedHellos: Record<string, unknown>[] = [];
    const bigPayload = "x".repeat(2_000);

    const server = createMockDaemonWsServer((msg, send, rawSocket) => {
      if (msg.type === "hello") {
        observedHellos.push(msg);
        rawSocket.write(encodeServerFrame(0x9, Buffer.from("ping")));
        send({
          type: "session",
          message: { type: "status", payload: { status: "server_info" } },
        });
        return;
      }
      if (msg.type === "session") {
        const inner = msg.message as Record<string, unknown>;
        if (inner.type === "import_agent_request") {
          send({
            type: "session",
            message: {
              type: "status",
              payload: {
                status: "agent_resumed",
                requestId: inner.requestId,
                agent: { id: "ag_123", workspaceId: "wks_456", note: bigPayload },
              },
            },
          });
        }
      }
    });

    await new Promise<void>((resolve) => server.listen(sockPath, resolve));
    try {
      await fs.writeFile(
        path.join(tmpDir, "paseo.pid"),
        JSON.stringify({
          pid: process.pid,
          listen: "127.0.0.1:6767",
          ownerEndpoint: sockPath,
          serverId: "srv_test",
        }),
      );
      await fs.writeFile(
        path.join(tmpDir, "local-credential"),
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      );

      const resolved = await resolveLocalDaemonTarget(tmpDir);
      assert.deepEqual(resolved, { kind: "ipc", socketPath: sockPath });

      const res = await sendLocalDaemonRequest<{ agentId: string; workspaceId: string }>({
        paseoHome: tmpDir,
        clientIdPrefix: "plugin-tui-import",
        buildMessage: (requestId) => ({
          type: "import_agent_request",
          requestId,
          providerId: "pi",
          providerHandleId: "sess-1",
          cwd: "/tmp/repo",
          workspaceId: "wks_456",
        }),
        matchResponse: (msg, payload, requestId) => {
          if (msg.type === "status" && payload?.requestId === requestId && payload.status === "agent_resumed") {
            const agent = payload.agent as Record<string, unknown>;
            return {
              done: true,
              value: { agentId: String(agent.id), workspaceId: String(agent.workspaceId) },
            };
          }
          return null;
        },
      });

      assert.deepEqual(res, { agentId: "ag_123", workspaceId: "wks_456" });
      assert.equal(observedHellos.length, 1);
      assert.equal("auth" in observedHellos[0]!, false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("retries without auth over passwordless TCP if stale local-credential triggers hello.rejected", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "op-tcp-retry-"));
    const observedAuths: Array<unknown> = [];

    const server = createMockDaemonWsServer((msg, send) => {
      if (msg.type === "hello") {
        observedAuths.push(msg.auth ?? null);
        if (msg.auth) {
          send({ type: "hello.rejected", reason: "localCredential unsupported" });
          return;
        }
        send({
          type: "session",
          message: { type: "status", payload: { status: "server_info" } },
        });
        return;
      }
      if (msg.type === "session") {
        const inner = msg.message as Record<string, unknown>;
        send({
          type: "session",
          message: {
            type: "echo_response",
            payload: { requestId: inner.requestId, ok: true },
          },
        });
      }
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      await fs.writeFile(
        path.join(tmpDir, "paseo.pid"),
        JSON.stringify({
          pid: process.pid,
          listen: `127.0.0.1:${port}`,
          serverId: "srv_tcp",
        }),
      );
      await fs.writeFile(
        path.join(tmpDir, "local-credential"),
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      );

      const res = await sendLocalDaemonRequest<{ ok: boolean }>({
        paseoHome: tmpDir,
        clientIdPrefix: "test-retry",
        buildMessage: (requestId) => ({ type: "echo", requestId }),
        matchResponse: (msg, payload, requestId) =>
          msg.type === "echo_response" && payload?.requestId === requestId
            ? { done: true, value: { ok: Boolean(payload.ok) } }
            : null,
      });

      assert.deepEqual(res, { ok: true });
      assert.equal(observedAuths.length, 2);
      assert.equal(observedAuths[1], null);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
