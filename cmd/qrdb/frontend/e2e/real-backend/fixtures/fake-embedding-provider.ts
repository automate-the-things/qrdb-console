// Copyright (c) 2026 Jeremy Hahn
// Copyright (c) 2026 Automate The Things, LLC
//
// This file is part of qrdb-console.
//
// qrdb-console is dual-licensed:
//
// 1. GNU Affero General Public License v3.0 (AGPL-3.0)
//    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
//
// 2. Commercial License
//    Contact licensing@automatethethings.com for commercial licensing options.

/**
 * An OpenAI-compatible embedding provider for the real-backend tier, modelled
 * on fakeEmbeddingProvider in test/integration/embedding_cli_test.go. qrdbd's
 * provider client sends POST <base_url>/embeddings and GET <base_url>/models;
 * this server answers both. Each text's vector is a pure function of the text
 * ({@link fakeVector}), so a spec can assert the exact numbers the UI shows,
 * and the server counts embedding calls so a spec can tell a cache hit (no
 * call) from a miss.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "http";
import type { AddressInfo } from "net";

/** The model the fake reports and qrdbd is configured with. */
export const FAKE_MODEL = "fake-embed-3";

/**
 * The vector the fake returns for text: its length, its UTF-16 code-unit sum
 * mod 97, and a constant, so two different texts almost always differ.
 */
export function fakeVector(text: string): number[] {
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
  return [text.length, sum % 97, 0.25];
}

export interface FakeEmbeddingProvider {
  /** The base_url to configure, ending in /v1. */
  readonly baseUrl: string;
  /** How many POST /embeddings calls the fake has answered. */
  embedCalls(): number;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

/** Starts the fake on a free loopback port. */
export async function startFakeEmbeddingProvider(): Promise<FakeEmbeddingProvider> {
  let calls = 0;
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://fake").pathname;
    if (req.method === "GET" && path === "/v1/models") {
      send(res, 200, { object: "list", data: [{ id: FAKE_MODEL, object: "model" }] });
      return;
    }
    if (req.method === "POST" && path === "/v1/embeddings") {
      void readBody(req).then((raw) => {
        let input: unknown;
        let model: unknown;
        try {
          ({ input, model } = JSON.parse(raw) as { input?: unknown; model?: unknown });
        } catch (err) {
          send(res, 400, { error: { message: String(err) } });
          return;
        }
        const texts = typeof input === "string" ? [input] : input;
        if (!Array.isArray(texts) || texts.some((t) => typeof t !== "string")) {
          send(res, 400, { error: { message: "input must be a string or an array of strings" } });
          return;
        }
        calls++;
        send(res, 200, {
          object: "list",
          data: (texts as string[]).map((t, index) => ({
            object: "embedding",
            embedding: fakeVector(t),
            index,
          })),
          model: typeof model === "string" && model !== "" ? model : FAKE_MODEL,
          usage: { prompt_tokens: texts.length, total_tokens: texts.length },
        });
      });
      return;
    }
    send(res, 404, { error: { message: `no route ${req.method} ${path}` } });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    embedCalls: () => calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
