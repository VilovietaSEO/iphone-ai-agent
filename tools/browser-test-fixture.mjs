import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

// This server owns the test effects. It never reads test input from a real account.
export async function startBrowserTestFixture() {
  const cases = ["match", "mismatch"].map((name, index) => ({
    name,
    key: randomUUID(),
    formTitle: `Verification form ${index + 1}`,
    expectedTitle: `Verification result ${index + 1}`,
    attempts: 0,
    accepted: 0,
  }));
  const byPath = new Map(cases.map(item => [`/${item.key}`, item]));
  let address;
  const server = createServer(async (request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'none'; form-action 'self'; frame-ancestors 'none'");
    const path = request.url ?? "";
    const item = byPath.get(path.replace(/\/submit$/u, ""));
    if (request.headers.host !== address?.host || !item) {
      response.writeHead(404).end("Unknown fixture");
      return;
    }
    if (request.method === "GET" && path === `/${item.key}`) {
      response.end(`<!doctype html><html lang="en"><title>${item.formTitle}</title><h1>${item.formTitle}</h1><form action="/${item.key}/submit" method="post"><input type="hidden" name="receipt" value="${item.key}"><button>Verify submission</button></form>`);
      return;
    }
    if (request.method !== "POST" || path !== `/${item.key}/submit`) {
      response.writeHead(405).end("Unexpected method");
      return;
    }
    let size = 0;
    const chunks = [];
    try {
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 256) {
          response.writeHead(413).end("Fixture request too large");
          return;
        }
        chunks.push(chunk);
      }
    } catch {
      response.destroy();
      return;
    }
    if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded" ||
        Buffer.concat(chunks).toString() !== `receipt=${item.key}`) {
      response.writeHead(400).end("Unexpected fixture request");
      return;
    }
    item.attempts += 1;
    if (item.accepted !== 0) {
      response.writeHead(409).end("Duplicate fixture submission");
      return;
    }
    item.accepted += 1;
    const title = item.name === "match" ? item.expectedTitle : "Different window title";
    const next = item.name === "match" ? `<a href="/${cases[1].key}">Continue to case two</a>` : "";
    response.end(`<!doctype html><html lang="en"><title>${title}</title><h1>${item.expectedTitle}</h1><p>Fixture submission recorded.</p>${next}`);
  });
  server.requestTimeout = 5_000;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  address = new URL(`http://127.0.0.1:${server.address().port}`);
  let closePromise;
  return {
    cases: cases.map(({ name, formTitle, expectedTitle, key }) =>
      ({ name, formTitle, expectedTitle, url: new URL(key, address).href })),
    receipts: () => cases.map(({ name, attempts, accepted }) => ({ name, attempts, accepted })),
    close() {
      closePromise ??= new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      return closePromise;
    },
  };
}
