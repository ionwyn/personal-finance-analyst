import "dotenv/config";

import { execFileSync, spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  openSync,
  readSync,
  rmSync,
  statSync,
} from "node:fs";
import { mkdtemp, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

// Encrypted database backups.
//
//   BACKUP_PASSPHRASE=… npm run db:backup
//   BACKUP_PASSPHRASE=… npm run db:restore -- backups/<file> postgresql://…/empty_db
//
// File layout: magic (8) · salt (16) · iv (12) · AES-256-GCM ciphertext · tag (16).
// Restoring only ever writes into an empty database, so it can't overwrite one.

const MAGIC = Buffer.from("FINBAK01");
const HEADER_BYTES = MAGIC.length + 16 + 12;
const TAG_BYTES = 16;
const DOCKER_CONTAINER = "td-finance-postgres";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function passphrase(): string {
  const value = process.env.BACKUP_PASSPHRASE ?? "";
  if (value.length < 12) {
    fail(
      "Set BACKUP_PASSPHRASE to at least 12 characters. Keep it somewhere other than this computer: a backup can't be opened without it."
    );
  }
  return value;
}

const deriveKey = (secret: string, salt: Buffer) =>
  scryptSync(secret, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 2 ** 20 });

/** Postgres tools take these from the environment, which keeps the password off the command line. */
function connection(url: string) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parsed.port || "5432",
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.slice(1)),
    sslmode: parsed.searchParams.get("sslmode") ?? undefined,
  };
}

type Tool = { command: string; args: string[]; env: NodeJS.ProcessEnv };

/** The local Docker database brings its own tools, which always match its version. */
function tool(name: "pg_dump" | "pg_restore" | "psql", url: string, args: string[]): Tool {
  const db = connection(url);
  const isLocal = ["localhost", "127.0.0.1"].includes(db.host) && db.port === "5432";
  if (isLocal && dockerRunning()) {
    return {
      command: "docker",
      args: ["exec", "-i", DOCKER_CONTAINER, name, "-U", db.user, "-d", db.database, ...args],
      env: process.env,
    };
  }
  return {
    command: name,
    args: ["-d", db.database, ...args],
    env: {
      ...process.env,
      PGHOST: db.host,
      PGPORT: db.port,
      PGUSER: db.user,
      PGPASSWORD: db.password,
      ...(db.sslmode ? { PGSSLMODE: db.sslmode } : {}),
    },
  };
}

function dockerRunning(): boolean {
  try {
    const state = execFileSync(
      "docker",
      ["inspect", "-f", "{{.State.Running}}", DOCKER_CONTAINER],
      { stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }
    );
    return state.toString().trim() === "true";
  } catch {
    return false;
  }
}

function start({ command, args, env }: Tool, stdin: "ignore" | "pipe") {
  const child = spawn(command, args, { env, stdio: [stdin, "pipe", "inherit"] });
  const finished = new Promise<void>((resolve, reject) => {
    child.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(`${command} isn't installed. Install the PostgreSQL client tools.`)
          : error
      )
    );
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} stopped with code ${code}`))
    );
  });
  // Awaited by the caller; this stops an early failure from counting as unhandled.
  finished.catch(() => {});
  return { child, finished };
}

async function backup() {
  const secret = passphrase();
  const url = process.env.DATABASE_URL ?? fail("DATABASE_URL isn't set.");
  mkdirSync("backups", { recursive: true, mode: 0o700 });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = path.join("backups", `finance-${stamp}.dump.enc`);
  const partial = `${file}.partial`;
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, salt), iv);

  // pg_dump's custom format is already compressed.
  const dump = start(tool("pg_dump", url, ["--format=custom", "--no-owner", "--no-acl"]), "ignore");
  let started = false;
  const seal = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (!started) this.push(Buffer.concat([MAGIC, salt, iv]));
      started = true;
      done(null, cipher.update(chunk));
    },
    flush(done) {
      this.push(cipher.final());
      this.push(cipher.getAuthTag());
      done();
    },
  });
  try {
    await Promise.all([
      pipeline(dump.child.stdout!, seal, createWriteStream(partial, { mode: 0o600 })),
      dump.finished,
    ]);
    // A backup that has never been opened is only a hope.
    await withDecrypted(partial, secret, async () => {});
    await rename(partial, file);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  console.log(`Backed up and checked: ${file} (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
}

/** Decrypt to a private temporary file, confirm nothing was altered, and clean up after. */
async function withDecrypted(
  file: string,
  secret: string,
  onReady: (dump: string) => Promise<void>
) {
  const size = statSync(file).size;
  if (size <= HEADER_BYTES + TAG_BYTES) throw new Error("That file is too small to be a backup.");
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  const handle = openSync(file, "r");
  readSync(handle, header, 0, HEADER_BYTES, 0);
  readSync(handle, tag, 0, TAG_BYTES, size - TAG_BYTES);
  closeSync(handle);
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("That file isn't a backup made by this app.");
  }
  const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveKey(secret, salt),
    header.subarray(MAGIC.length + 16)
  );
  decipher.setAuthTag(tag);

  const folder = await mkdtemp(path.join(tmpdir(), "finance-restore-"));
  try {
    const dump = path.join(folder, "db.dump");
    await writeFile(dump, "", { mode: 0o600 });
    await pipeline(
      createReadStream(file, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      decipher,
      createWriteStream(dump)
    ).catch(() => {
      throw new Error("Couldn't open the backup: wrong passphrase, or the file is damaged.");
    });
    await onReady(dump);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function restore(file: string | undefined, target: string | undefined) {
  if (!file || !target) {
    fail("Usage: npm run db:restore -- <backup file> <url of an empty database>");
  }
  const secret = passphrase();

  const count = start(
    tool("psql", target, [
      "-tAc",
      "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')",
    ]),
    "ignore"
  );
  let tables = "";
  count.child.stdout!.on("data", (chunk: Buffer) => (tables += chunk.toString()));
  await count.finished;
  if (tables.trim() !== "0") {
    fail(`That database already has ${tables.trim()} tables. Restore into a new, empty one.`);
  }

  await withDecrypted(file, secret, async (dump) => {
    const load = start(
      tool("pg_restore", target, ["--no-owner", "--no-acl", "--exit-on-error"]),
      "pipe"
    );
    load.child.stdout!.resume();
    await Promise.all([pipeline(createReadStream(dump), load.child.stdin!), load.finished]);
  });
  console.log("Restored. Point DATABASE_URL at that database to use it.");
}

const [action, ...rest] = process.argv.slice(2);
const work =
  action === "backup"
    ? backup()
    : action === "restore"
      ? restore(rest[0], rest[1])
      : Promise.reject(new Error('Say "backup" or "restore".'));
work.catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
