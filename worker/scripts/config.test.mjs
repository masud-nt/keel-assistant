import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { needed, render } from "./config.mjs";

const template = readFileSync(new URL("../wrangler.template.jsonc", import.meta.url), "utf8");
const parse = (text) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ""));

test("works without a .env, for a server on this computer", () => {
  const c = parse(render(template, {}));
  assert.equal(c.name, "keel");
  assert.equal(c.vars.PUBLIC_URL, "http://localhost:8787");
});

test("puts each value where it belongs, also for the staging copy", () => {
  const c = parse(render(template, { WORKER_NAME: "mine", MEDIA_BUCKET: "pics", PUBLIC_URL: "https://a.dev", D1_DATABASE_ID: "id-1", STAGING_PUBLIC_URL: "https://b.dev", STAGING_D1_DATABASE_ID: "id-2" }));
  assert.deepEqual([c.name, c.r2_buckets[0].bucket_name, c.vars.PUBLIC_URL, c.d1_databases[0].database_id], ["mine", "pics", "https://a.dev", "id-1"]);
  const s = c.env.staging;
  assert.deepEqual([s.name, s.vars.PUBLIC_URL, s.d1_databases[0].database_id], ["mine-staging", "https://b.dev", "id-2"]);
});

test("refuses to deploy while something is missing", () => {
  assert.throws(() => render(template, { PUBLIC_URL: "https://a.dev", D1_DATABASE_ID: " " }, needed(["deploy"])), /D1_DATABASE_ID/);
  assert.throws(() => render(template, { PUBLIC_URL: "https://keel.<your-subdomain>.workers.dev", D1_DATABASE_ID: "x" }, needed(["deploy"])), /PUBLIC_URL/);
});

test("asks for the staging values only when staging is meant", () => {
  assert.deepEqual(needed(["deploy", "--env", "staging"]), ["STAGING_PUBLIC_URL", "STAGING_D1_DATABASE_ID"]);
  assert.deepEqual(needed(["d1", "migrations", "apply", "ACCOUNTS", "--remote"]), ["D1_DATABASE_ID"]);
  assert.deepEqual(needed(["d1", "migrations", "apply", "ACCOUNTS", "--local"]), []);
});
