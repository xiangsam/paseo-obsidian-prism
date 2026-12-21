import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import type { Socket } from "node:net";
import os from "node:os";
import path from "node:path";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_WS_FRAME_BYTES = 32 * 1024 * 1024;
const LEGACY_LOCAL_CREDENTIAL_RE = /^[A-Za-z0-9_-]{20,128}$/;

export type LocalDaemonTarget =
  | { kind: "ipc"; socketPath: string }
  | { kind: "tcp"; url: string; legacyToken?: string };

interface MinimalDaemonSocket {
  send(data: string): void;
  close(): void;
}

interface DaemonSocketHandlers {
  onOpen: () => void;
  onMessage: (text: string) => void;
  onError: () => void;
  onClose: () => void;
}

function isProcessAlive(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

export function extractIpcSocketPath(endpoint: string): string | null {
  const trimmed = endpoint.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("unix://")) return trimmed.slice("unix://".length) || null;
  if (trimmed.startsWith("unix:")) return trimmed.slice("unix:".length) || null;
  if (trimmed.startsWith("ws+unix:")) return trimmed.slice("ws+unix:".length) || null;
  if (trimmed.startsWith("pipe://")) return trimmed.slice("pipe://".length) || null;
  if (trimmed.startsWith("/") || trimmed.startsWith("\\\\.\\pipe\\")) return trimmed;
  return null;
}

async function readWorkerOwnerEndpoint(
  paseoHome: string,
  supervisorPid: number,
  serverId: string,
): Promise<string | null> {
  try {
    const raw = await fs.readFile(path.join(paseoHome, "worker-owner-endpoint.json"), "utf8");
    const parsed = JSON.parse(raw) as {
      pid?: unknown;
      supervisorPid?: unknown;
      serverId?: unknown;
      ownerEndpoint?: unknown;
    };
    if (
      parsed?.supervisorPid === supervisorPid &&
      parsed?.serverId === serverId &&
      typeof parsed?.ownerEndpoint === "string" &&
      parsed.ownerEndpoint.trim() &&
      isProcessAlive(parsed.pid)
    ) {
      return extractIpcSocketPath(parsed.ownerEndpoint);
    }
  } catch {
    // No worker-owner-endpoint.json or unreadable
  }
  return null;
}

/**
 * Resolves the local Paseo daemon endpoint, preferring Paseo v0.22+ private
 * local owner IPC (`paseo.pid` `ownerEndpoint`, or `worker-owner-endpoint.json`
 * during an in-place supervisor upgrade) and falling back to loopback TCP
 * (attaching legacy `local-credential` ONLY for pre-IPC daemons without an
 * owner endpoint).
 */
export async function resolveLocalDaemonTarget(
  paseoHome = process.env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo"),
): Promise<LocalDaemonTarget | null> {
  let pidListen: string | null = null;
  let sawPreIpcPid = false;

  try {
    const rawPid = await fs.readFile(path.join(paseoHome, "paseo.pid"), "utf8");
    const pidInfo = JSON.parse(rawPid) as {
      pid?: unknown;
      ownerEndpoint?: unknown;
      listen?: unknown;
      serverId?: unknown;
    };
    if (isProcessAlive(pidInfo?.pid)) {
      if (typeof pidInfo.ownerEndpoint === "string" && pidInfo.ownerEndpoint.trim()) {
        const ipcPath = extractIpcSocketPath(pidInfo.ownerEndpoint);
        if (ipcPath) return { kind: "ipc", socketPath: ipcPath };
      }

      if (typeof pidInfo.serverId === "string" && pidInfo.serverId.trim()) {
        const workerIpcPath = await readWorkerOwnerEndpoint(
          paseoHome,
          pidInfo.pid as number,
          pidInfo.serverId,
        );
        if (workerIpcPath) return { kind: "ipc", socketPath: workerIpcPath };
      }

      sawPreIpcPid = true;
      if (typeof pidInfo.listen === "string" && pidInfo.listen.trim()) {
        pidListen = pidInfo.listen.trim();
      }
    }
  } catch {
    // paseo.pid missing or unreadable
  }

  let listen = pidListen || "127.0.0.1:6767";
  if (!pidListen) {
    try {
      const rawCfg = await fs.readFile(path.join(paseoHome, "config.json"), "utf8");
      const parsed = JSON.parse(rawCfg) as { daemon?: { listen?: unknown } };
      const cfgListen = parsed?.daemon?.listen;
      if (typeof cfgListen === "string" && cfgListen.trim()) {
        listen = cfgListen.trim();
      } else if (
        cfgListen &&
        typeof cfgListen === "object" &&
        typeof (cfgListen as { address?: unknown }).address === "string" &&
        (cfgListen as { address: string }).address.trim()
      ) {
        listen = (cfgListen as { address: string }).address.trim();
      }
    } catch {
      // Use default listen address
    }
  }

  const directIpc = extractIpcSocketPath(listen);
  if (directIpc) {
    return { kind: "ipc", socketPath: directIpc };
  }

  const normalizedListen = listen
    .replace(/^https?:\/\//i, "")
    .replace(/^wss?:\/\//i, "")
    .replace(/^tcp:\/\//i, "")
    .replace(/\/.*$/, "");

  const hostPort = normalizedListen.startsWith(":")
    ? `127.0.0.1${normalizedListen}`
    : normalizedListen
        .replace(/^0\.0\.0\.0:/, "127.0.0.1:")
        .replace(/^\[::\]:/, "[::1]:");

  let legacyToken: string | undefined;
  if (sawPreIpcPid || !pidListen) {
    try {
      const rawTok = (await fs.readFile(path.join(paseoHome, "local-credential"), "utf8")).trim();
      if (LEGACY_LOCAL_CREDENTIAL_RE.test(rawTok)) {
        legacyToken = rawTok;
      }
    } catch {
      // Unauthenticated daemon or v0.22+ without local-credential
    }
  }

  return {
    kind: "tcp",
    url: `ws://${hostPort}/ws`,
    ...(legacyToken ? { legacyToken } : {}),
  };
}

function encodeClientFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  const mask = randomBytes(4);
  let headerLen = 2;
  if (len >= 126 && len <= 0xffff) headerLen = 4;
  else if (len > 0xffff) headerLen = 10;

  const frame = Buffer.allocUnsafe(headerLen + 4 + len);
  frame[0] = 0x80 | (opcode & 0x0f);
  if (len < 126) {
    frame[1] = 0x80 | len;
  } else if (len <= 0xffff) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 0x80 | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
  }

  mask.copy(frame, headerLen);
  const payloadOffset = headerLen + 4;
  for (let i = 0; i < len; i++) {
    frame[payloadOffset + i] = payload[i]! ^ mask[i & 3]!;
  }
  return frame;
}

/**
 * Minimal zero-dependency RFC 6455 WebSocket client over a Unix domain socket
 * or Windows named pipe (used to talk to Paseo v0.22+ private owner IPC).
 */
export function openIpcWebSocket(
  socketPath: string,
  handlers: DaemonSocketHandlers,
): MinimalDaemonSocket {
  const key = randomBytes(16).toString("base64");
  const expectedAccept = createHash("sha1")
    .update(key + WS_GUID)
    .digest("base64");

  let activeSocket: Socket | null = null;
  let closed = false;
  let opened = false;
  let buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  let fragmentedOpcode: number | null = null;
  let fragmentedChunks: Buffer[] = [];
  let fragmentedBytes = 0;

  const emitCloseOnce = () => {
    if (closed) return;
    closed = true;
    handlers.onClose();
  };

  const emitErrorAndClose = () => {
    if (closed) return;
    closed = true;
    try {
      activeSocket?.destroy();
    } catch {
      // Ignore destroy error
    }
    handlers.onError();
  };

  const sendRaw = (opcode: number, payload: Buffer) => {
    if (closed || !activeSocket || activeSocket.destroyed) return;
    try {
      activeSocket.write(encodeClientFrame(opcode, payload));
    } catch {
      emitErrorAndClose();
    }
  };

  const processBuffer = () => {
    while (!closed && buffer.length >= 2) {
      const b0 = buffer[0]!;
      const b1 = buffer[1]!;
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        const bigLen = buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) {
          emitErrorAndClose();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_FRAME_BYTES) {
        emitErrorAndClose();
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const maskKey = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i]! ^ maskKey[i & 3]!;
        }
        payload = unmasked;
      } else {
        payload = Buffer.from(payload);
      }

      buffer = buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        try {
          activeSocket?.end();
        } catch {
          // Ignore
        }
        emitCloseOnce();
        return;
      }
      if (opcode === 0x9) {
        sendRaw(0x0a, payload);
        continue;
      }
      if (opcode === 0x0a) {
        continue;
      }

      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          fragmentedOpcode = null;
          fragmentedChunks = [];
          fragmentedBytes = 0;
          handlers.onMessage(payload.toString("utf8"));
        } else {
          fragmentedOpcode = opcode;
          fragmentedChunks = [payload];
          fragmentedBytes = payload.length;
        }
        continue;
      }

      if (opcode === 0x0 && fragmentedOpcode !== null) {
        fragmentedBytes += payload.length;
        if (fragmentedBytes > MAX_WS_FRAME_BYTES) {
          emitErrorAndClose();
          return;
        }
        fragmentedChunks.push(payload);
        if (fin) {
          const combined = Buffer.concat(fragmentedChunks);
          fragmentedOpcode = null;
          fragmentedChunks = [];
          fragmentedBytes = 0;
          handlers.onMessage(combined.toString("utf8"));
        }
      }
    }
  };

  const req = http.request({
    socketPath,
    path: "/ws",
    method: "GET",
    headers: {
      Host: "localhost",
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Key": key,
      "Sec-WebSocket-Version": "13",
    },
  });

  req.on("upgrade", (res, socket, head) => {
    const acceptHeader = res.headers["sec-websocket-accept"];
    const accept = Array.isArray(acceptHeader) ? acceptHeader[0] : acceptHeader;
    if (res.statusCode !== 101 || accept !== expectedAccept) {
      socket.destroy();
      emitErrorAndClose();
      return;
    }

    activeSocket = socket;
    if (closed) {
      socket.destroy();
      return;
    }

    socket.on("data", (chunk: Buffer) => {
      if (closed) return;
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
      processBuffer();
    });
    socket.on("error", () => emitErrorAndClose());
    socket.on("close", () => emitCloseOnce());

    opened = true;
    handlers.onOpen();

    if (head && head.length > 0 && !closed) {
      buffer = head;
      processBuffer();
    }
  });

  req.on("response", (res) => {
    res.resume();
    emitErrorAndClose();
  });

  req.on("error", () => emitErrorAndClose());
  req.end();

  return {
    send(data: string) {
      if (!opened || closed) throw new Error("IPC WebSocket is not open");
      sendRaw(0x1, Buffer.from(data, "utf8"));
    },
    close() {
      if (closed) return;
      if (opened && activeSocket && !activeSocket.destroyed) {
        try {
          activeSocket.write(encodeClientFrame(0x8, Buffer.alloc(0)));
        } catch {
          // Ignore
        }
      }
      closed = true;
      try {
        req.destroy();
      } catch {
        // Ignore
      }
      try {
        activeSocket?.end();
        activeSocket?.destroy();
      } catch {
        // Ignore
      }
    },
  };
}

function openTcpWebSocket(url: string, handlers: DaemonSocketHandlers): MinimalDaemonSocket | null {
  if (typeof WebSocket !== "function") return null;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    return null;
  }
  ws.addEventListener("open", () => handlers.onOpen());
  ws.addEventListener("message", (ev) => handlers.onMessage(String(ev.data)));
  ws.addEventListener("error", () => handlers.onError());
  ws.addEventListener("close", () => handlers.onClose());
  return {
    send(data: string) {
      ws.send(data);
    },
    close() {
      try {
        ws.close();
      } catch {
        // Ignore
      }
    },
  };
}

export interface LocalDaemonRequestOptions<T> {
  paseoHome?: string;
  clientIdPrefix: string;
  timeoutMs?: number;
  buildMessage: (requestId: string) => Record<string, unknown>;
  matchResponse: (
    msg: Record<string, unknown>,
    payload: Record<string, unknown> | null,
    requestId: string,
  ) => { done: true; value: T } | { done: true; error: Error } | null;
  onTimeoutAfterSend?: () => Error | null;
}

async function runSingleDaemonAttempt<T>(
  target: LocalDaemonTarget,
  includeLegacyToken: boolean,
  input: LocalDaemonRequestOptions<T>,
): Promise<
  | { status: "ok"; value: T }
  | { status: "error"; error: Error }
  | { status: "rejected" }
  | { status: "unavailable" }
> {
  const requestId = `req_${randomUUID()}`;
  const clientId = `${input.clientIdPrefix}-${randomUUID().slice(0, 8)}`;
  const timeoutMs = input.timeoutMs ?? 25_000;

  return await new Promise((resolve) => {
    let settled = false;
    let sentRequest = false;
    let sock: MinimalDaemonSocket | null = null;

    const finish = (
      result:
        | { status: "ok"; value: T }
        | { status: "error"; error: Error }
        | { status: "rejected" }
        | { status: "unavailable" },
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock?.close();
      } catch {
        // Ignore close errors
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      if (sentRequest && input.onTimeoutAfterSend) {
        const timeoutErr = input.onTimeoutAfterSend();
        if (timeoutErr) {
          finish({ status: "error", error: timeoutErr });
          return;
        }
      }
      finish({ status: "unavailable" });
    }, timeoutMs);

    const handlers: DaemonSocketHandlers = {
      onOpen: () => {
        try {
          const authField =
            target.kind === "tcp" && includeLegacyToken && target.legacyToken
              ? { auth: { kind: "localCredential", token: target.legacyToken } }
              : {};
          sock?.send(
            JSON.stringify({
              type: "hello",
              clientId,
              clientType: "cli",
              protocolVersion: 1,
              ...authField,
            }),
          );
        } catch {
          finish({ status: "unavailable" });
        }
      },
      onMessage: (rawText) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          return;
        }

        if (data.type === "hello.rejected") {
          finish({ status: "rejected" });
          return;
        }

        if (data.type !== "session" || !data.message || typeof data.message !== "object") {
          return;
        }

        const msg = data.message as Record<string, unknown>;
        const payload =
          msg.payload && typeof msg.payload === "object"
            ? (msg.payload as Record<string, unknown>)
            : null;

        if (!sentRequest && msg.type === "status" && payload?.status === "server_info") {
          sentRequest = true;
          try {
            sock?.send(
              JSON.stringify({
                type: "session",
                message: input.buildMessage(requestId),
              }),
            );
          } catch {
            finish({ status: "unavailable" });
          }
          return;
        }

        const matched = input.matchResponse(msg, payload, requestId);
        if (matched?.done) {
          if ("error" in matched) finish({ status: "error", error: matched.error });
          else finish({ status: "ok", value: matched.value });
        }
      },
      onError: () => finish({ status: "unavailable" }),
      onClose: () => finish({ status: "unavailable" }),
    };

    sock =
      target.kind === "ipc"
        ? openIpcWebSocket(target.socketPath, handlers)
        : openTcpWebSocket(target.url, handlers);

    if (!sock) {
      finish({ status: "unavailable" });
    }
  });
}

/**
 * Executes a single request/response exchange against the local Paseo daemon.
 * Uses Paseo v0.22+ private owner IPC when available; on legacy TCP fallback,
 * if a stale `local-credential` file causes `hello.rejected` against a
 * passwordless v0.22+ TCP listener, retries once without auth.
 */
export async function sendLocalDaemonRequest<T>(
  input: LocalDaemonRequestOptions<T>,
): Promise<T | null> {
  const target = await resolveLocalDaemonTarget(input.paseoHome);
  if (!target) return null;

  const first = await runSingleDaemonAttempt(target, true, input);
  if (first.status === "ok") return first.value;
  if (first.status === "error") throw first.error;

  if (first.status === "rejected" && target.kind === "tcp" && target.legacyToken) {
    const retry = await runSingleDaemonAttempt(target, false, input);
    if (retry.status === "ok") return retry.value;
    if (retry.status === "error") throw retry.error;
  }

  return null;
}
