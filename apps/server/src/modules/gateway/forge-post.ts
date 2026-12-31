import { request } from "node:http";
import { Readable } from "node:stream";

// A fresh direct loopback socket. Neither proxy environment variables nor
// redirects can change its destination. Never forward browser headers.
export function localForgePost(
  body: string,
  signal: AbortSignal,
  limit: number,
): Promise<Response> {
  if (Buffer.byteLength(body) > limit) throw new Error("invalid");
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port: 18891,
        path: "/v1/workspace",
        method: "POST",
        agent: false,
        signal,
        maxHeaderSize: 8192,
        headers: {
          "X-Vaenyx-Forge": "1",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "Cache-Control": "no-store",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (![200, 400, 403, 404, 409, 413, 503].includes(status)) {
          res.destroy();
          reject(new Error("offline"));
          return;
        }
        resolve(
          new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
            status,
            headers: {
              "content-type": res.headers["content-type"] ?? "",
              "content-length": res.headers["content-length"] ?? "",
            },
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
