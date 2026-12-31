import { createServer } from "node:http";

import { readFile } from "node:fs/promises";

import { extname, resolve, sep } from "node:path";

import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../src/", import.meta.url)));

const port = Number(process.env.PORT || 4173);

const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon"
};

createServer((async (request, response) => {
    try {
        const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
        const file = resolve(root, `.${pathname.endsWith("/") ? `${pathname}index.html` : pathname}`);
        if (!file.startsWith(root + sep)) throw new Error("Outside the web root.");
        const body = await readFile(file);
        response.writeHead(200, {
            "content-type": contentTypes[extname(file)] ?? "application/octet-stream",
            "cache-control": "no-store"
        });
        response.end(request.method === "HEAD" ? undefined : body);
    } catch {
        response.writeHead(404, {
            "content-type": "text/plain; charset=utf-8"
        });
        response.end("Not found");
    }
})).listen(port, "127.0.0.1");
