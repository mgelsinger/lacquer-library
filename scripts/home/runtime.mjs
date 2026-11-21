import { createHash } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare, Log, LogLevel } from "miniflare";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const serverRoot = resolve(projectRoot, "dist/server");
const migrationsRoot = resolve(projectRoot, "drizzle");
const migrationTable = "__lacquer_home_migrations";

async function applyMigrations(database) {
  await database.prepare(`CREATE TABLE IF NOT EXISTS ${migrationTable} (
    name TEXT PRIMARY KEY NOT NULL,
    sha256 TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`).run();

  const filenames = (await readdir(migrationsRoot))
    .filter((name) => /^\d+_[a-zA-Z0-9_-]+\.sql$/.test(name))
    .sort();
  if (filenames.length === 0) {
    throw new Error("No database migrations found. Include the drizzle directory in the image.");
  }

  const { results } = await database
    .prepare(`SELECT name, sha256 FROM ${migrationTable}`)
    .all();
  const applied = new Map(results.map((row) => [row.name, row.sha256]));
  for (const name of applied.keys()) {
    if (!filenames.includes(name)) {
      throw new Error(`Previously applied database migration is missing: ${name}`);
    }
  }

  for (const name of filenames) {
    const sql = (await readFile(resolve(migrationsRoot, name), "utf8"))
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n");
    const hash = createHash("sha256").update(sql).digest("hex");
    if (applied.has(name)) {
      if (applied.get(name) !== hash) {
        throw new Error(`Previously applied database migration was modified: ${name}`);
      }
      continue;
    }

    // Drizzle inserts this separator between statements. D1 exec() splits on
    // newlines, so prepared statements preserve multiline CREATE TABLE SQL.
    const statements = sql
      .split(/-->\s*statement-breakpoint/g)
      .map((statement) => statement.trim())
      .filter(Boolean);
    if (statements.length === 0) {
      throw new Error(`Database migration is empty: ${name}`);
    }
    await database.batch([
      ...statements.map((statement) => database.prepare(statement)),
      database.prepare(`INSERT INTO ${migrationTable} (name, sha256, applied_at) VALUES (?, ?, ?)`)
        .bind(name, hash, new Date().toISOString()),
    ]);
    console.info(`Applied database migration ${name}`);
  }
}

/** Run the production Worker with local, persistent D1 and R2 storage. */
export async function createRuntime({ dataDir }) {
  if (typeof dataDir !== "string" || !dataDir.trim()) {
    throw new Error("A persistent dataDir is required.");
  }
  const storageRoot = resolve(dataDir);
  await mkdir(storageRoot, { recursive: true, mode: 0o700 });

  const config = JSON.parse(await readFile(resolve(serverRoot, "wrangler.json"), "utf8"));
  const filenames = (await readdir(serverRoot, { recursive: true }))
    .filter((name) => /\.m?js$/.test(name) && name !== "index.js")
    .sort();
  // Vinext contains dynamic imports. Explicitly supplying every built module
  // avoids Miniflare's static dependency scanner; the entrypoint must be first.
  const modules = ["index.js", ...filenames].map((name) => ({
    type: "ESModule",
    path: resolve(serverRoot, name),
  }));
  const miniflare = new Miniflare({
    name: "lacquer-library-home",
    host: "127.0.0.1",
    port: 0,
    modules,
    modulesRoot: serverRoot,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags ?? [],
    assets: {
      directory: resolve(projectRoot, "dist/client"),
      binding: "ASSETS",
      routerConfig: { has_user_worker: true },
    },
    d1Databases: { DB: "lacquer-library-home" },
    r2Buckets: { BUCKET: "lacquer-library-home" },
    d1Persist: resolve(storageRoot, "d1"),
    r2Persist: resolve(storageRoot, "r2"),
    cachePersist: false,
    cf: false,
    telemetry: { enabled: false },
    log: new Log(LogLevel.WARN),
    logRequests: false,
  });

  try {
    await miniflare.ready;
    await applyMigrations(await miniflare.getD1Database("DB"));
  } catch (error) {
    await miniflare.dispose();
    throw error;
  }

  return {
    fetch(request) {
      const hasBody = request.method !== "GET" && request.method !== "HEAD";
      return miniflare.dispatchFetch(request.url, {
        method: request.method,
        headers: request.headers,
        ...(hasBody && request.body ? { body: request.body, duplex: "half" } : {}),
        redirect: "manual",
      });
    },
    dispose: () => miniflare.dispose(),
  };
}
