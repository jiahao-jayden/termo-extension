import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { authors, verifySources } from "./verify-pr.mjs";
import { computeChangedPlan } from "./changed-extensions.mjs";

test("authors and contributors must be distinct GitHub logins", () => {
  for (const pkg of [
    {},
    { author: "alice", contributors: ["ALICE"] },
    { author: "@evil" },
    { author: "a", contributors: ["b c"] },
  ])
    assert.throws(() => authors(pkg));
});

test("manifest author controls review assignment, not certification or runner selection", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "termo-authors-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  const dir = join(cwd, "extensions", "demo");
  mkdirSync(dir, { recursive: true });
  const save = (author, extra = {}) =>
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        author,
        contributors: ["bob"],
        termo: { id: "demo", api: 1, platforms: ["darwin"], ...extra },
      }),
    );
  const options = { cwd, actor: "alice", owner: "admin" };
  save("alice");
  assert.match(verifySources(options), /demo\/ @alice @bob/);
  assert.throws(() => verifySources({ ...options, actor: "eve" }), /作者/);
  git("add", ".");
  git("commit", "-qm", "first");
  options.baseRef = git("rev-parse", "HEAD");
  save("eve");
  assert.throws(() => verifySources({ ...options, actor: "eve" }), /作者/);
  assert.match(verifySources({ ...options, actor: "admin" }), /@eve/);
  assert.match(verifySources({ ...options, approved: true }), /@eve/);
  for (const field of ["official", "runner", "publisher", "status"]) {
    save("alice", { [field]: true });
    assert.throws(() => verifySources(options), /禁止/);
  }
  save("alice");
  assert.equal(computeChangedPlan({ cwd }).runtimeMatrix[0].runner, "macos-latest");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ author: "alice", termo: { id: "demo", api: 1, platforms: ["darwin"] } }),
  );
  git("commit", "-qam", "contributors");
  assert.deepEqual(computeChangedPlan(options).metadataOnly, ["demo"]);
});
