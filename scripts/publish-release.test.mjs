import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { computeChangedPlan } from "./changed-extensions.mjs";
import { packageExtensionDirectory, writeDeterministicZip } from "./package-extension.mjs";
import {
  canonicalSigningPayload,
  inspectPackageZip,
  publishMetadataUpdate,
  publishRuntimeExtension,
  sha256Hex,
} from "./publish-release.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "..");

test("packages real meeting-notes into .termoext, verifies, signs, and publishes idempotently", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privB64 = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url");
  const tmp = mkdtempSync(join(tmpdir(), "termo-ext-pub-"));
  try {
    const artifactsDir = join(tmp, "artifacts");
    const pkgOut = join(artifactsDir, "ext-pkg-meeting-notes", "meeting-notes.termoext");
    const built = packageExtensionDirectory(join(REPO_ROOT, "extensions", "meeting-notes"), pkgOut);
    assert.ok(built.size > 0);

    const sha = "a".repeat(40);
    writeFileSync(
      join(artifactsDir, "ext-pkg-meeting-notes", "provenance.json"),
      JSON.stringify({ extensionId: "meeting-notes", sourceCommit: sha }),
    );

    const pkgBytes = readFileSync(pkgOut);
    const inspected = inspectPackageZip(pkgBytes);
    assert.equal(inspected.id, "meeting-notes");
    assert.equal(inspected.api, 1);

    let published = false;
    const fetchImpl = async (url, init) => {
      if (url.endsWith("/publish/plan")) {
        if (published) {
          return new Response(
            JSON.stringify({ status: "already-published", release: { releaseVersion: 1 } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ status: "ready", nextReleaseVersion: 1 }), {
          status: 200,
        });
      }
      if (url.endsWith("/publish")) {
        const meta = JSON.parse(init.body.get("metadata"));
        assert.equal(meta.extensionId, "meeting-notes");
        assert.equal(meta.releaseVersion, 1);
        assert.equal(meta.contentSha256, sha256Hex(pkgBytes));
        assert.ok(init.body.get("icon"), "icon.svg should be uploaded");
        const ok = verify(
          null,
          Buffer.from(canonicalSigningPayload(meta), "utf8"),
          publicKey,
          Buffer.from(meta.signature, "base64url"),
        );
        assert.equal(ok, true, "Ed25519 signature must verify");
        published = true;
        return new Response(
          JSON.stringify({ idempotent: false, release: { releaseVersion: 1 } }),
          { status: 201 },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const first = await publishRuntimeExtension({
      repoRoot: REPO_ROOT,
      artifactsDir,
      extensionId: "meeting-notes",
      sourceCommit: sha,
      repository: "jiahao-jayden/termo-extension",
      cloudUrl: "https://termo.we0.ai",
      publishToken: "t".repeat(40),
      signingKeyId: "k1",
      signingPrivateKey: privB64,
      fetchImpl,
    });
    assert.equal(first.release.releaseVersion, 1);

    // Retry hits idempotent already-published without re-uploading.
    const retry = await publishRuntimeExtension({
      repoRoot: REPO_ROOT,
      artifactsDir,
      extensionId: "meeting-notes",
      sourceCommit: sha,
      repository: "jiahao-jayden/termo-extension",
      cloudUrl: "https://termo.we0.ai",
      publishToken: "t".repeat(40),
      signingKeyId: "k1",
      signingPrivateKey: privB64,
      fetchImpl,
    });
    assert.equal(retry.status, "already-published");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("rejects symlinks in publish job, extensionless ELF binaries, and handles delisting & registry-only diffs", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "termo-ext-sec-"));
  try {
    // 1. Extensionless ELF binary inside ZIP rejected.
    const elfZip = writeDeterministicZip([
      {
        name: "package.json",
        data: Buffer.from(
          JSON.stringify({
            name: "x",
            termo: { id: "demo", api: 1, displayName: "Demo", backend: "backend/index.js" },
          }),
        ),
      },
      { name: "backend/index.js", data: Buffer.from("export default {};") },
      { name: "assets/helper", data: new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]) },
    ]);
    assert.throws(() => inspectPackageZip(elfZip), /原生可执行文件/);

    // 2. Symlink in README.md rejected before reading or uploading!
    const fakeRepo = join(tmp, "repo");
    const extDir = join(fakeRepo, "extensions", "demo");
    mkdirSync(join(fakeRepo, "registry"), { recursive: true });
    mkdirSync(extDir, { recursive: true });
    writeFileSync(
      join(fakeRepo, "registry", "extensions.json"),
      JSON.stringify({
        schemaVersion: 1,
        teamReviewers: ["admin"],
        extensions: {
          demo: { id: "demo", owner: "alice", maintainers: ["alice"], official: false, status: "active" },
        },
      }),
    );
    writeFileSync(
      join(extDir, "package.json"),
      JSON.stringify({
        name: "termo-ext-demo",
        termo: { id: "demo", api: 1, displayName: "Demo" },
      }),
    );
    const secretFile = join(tmp, "secret.txt");
    writeFileSync(secretFile, "TOP_SECRET_SIGNING_KEY");
    symlinkSync(secretFile, join(extDir, "README.md"));

    await assert.rejects(
      () =>
        publishMetadataUpdate({
          repoRoot: fakeRepo,
          extensionId: "demo",
          sourceCommit: "b".repeat(40),
          repository: "o/r",
          cloudUrl: "https://termo.we0.ai",
          publishToken: "t".repeat(40),
          fetchImpl: async () => {
            throw new Error("should not call fetch on symlink");
          },
        }),
      /符号链接/,
    );

    // 3. Real git repo: registry-only delisting schedules extension in metadataOnly (not runtimeMatrix)
    //    and publishMetadataUpdate works even after extensions/<id>/ is removed.
    rmSync(join(extDir, "README.md"));
    writeFileSync(join(extDir, "README.md"), "# Demo\n");
    const git = (args) => execFileSync("git", args, { cwd: fakeRepo, encoding: "utf8" }).trim();
    git(["init", "-b", "main"]);
    git(["config", "user.email", "test@termo.dev"]);
    git(["config", "user.name", "Test"]);
    git(["add", "."]);
    git(["commit", "-m", "init"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    // Delist demo and remove extensions/demo
    rmSync(extDir, { recursive: true, force: true });
    writeFileSync(
      join(fakeRepo, "registry", "extensions.json"),
      JSON.stringify({
        schemaVersion: 1,
        teamReviewers: ["admin"],
        extensions: {
          demo: { id: "demo", owner: "alice", maintainers: ["alice"], official: false, status: "delisted" },
        },
      }),
    );
    git(["add", "-A"]);
    git(["commit", "-m", "delist demo"]);

    const plan = computeChangedPlan({ baseRef: baseSha, cwd: fakeRepo });
    assert.deepEqual(plan.runtimeMatrix, []);
    assert.deepEqual(plan.metadataOnly, ["demo"]);

    let sentMeta = null;
    await publishMetadataUpdate({
      repoRoot: fakeRepo,
      extensionId: "demo",
      sourceCommit: git(["rev-parse", "HEAD"]),
      repository: "o/r",
      cloudUrl: "https://termo.we0.ai",
      publishToken: "t".repeat(40),
      fetchImpl: async (_url, init) => {
        sentMeta = JSON.parse(init.body.get("metadata"));
        return new Response(JSON.stringify({ extension: { id: "demo", status: "delisted" } }), {
          status: 200,
        });
      },
    });
    assert.equal(sentMeta.status, "delisted");
    assert.equal(sentMeta.extensionId, "demo");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
