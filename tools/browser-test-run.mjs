import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { createLocalRuntime } from "../harness/local-runtime.mjs";
import { createSkillInstaller, createSkillSyntaxValidator } from "../harness/skill-install.mjs";
import { useSkillHome } from "../skill-system/skills.mjs";
import { startBrowserTestFixture } from "./browser-test-fixture.mjs";
import { prepareFixtureWindow } from "./browser-test-window.mjs";

const execute = promisify(execFile);
const capabilities = ["computer.windows", "computer.observe", "computer.open", "computer.press"];
const appRoot = fileURLToPath(new URL("../skill-packages/local-browser", import.meta.url));
const button = "Verify submission";
const browserFailure = reason => Object.assign(new Error(reason), { browserFailure: true });

export async function prepareTestSkill(verifyAuthorization) {
  const directory = await mkdtemp(join(tmpdir(), "iphone-agent-browser-skill-"));
  const root = join(directory, "skills");
  const archive = join(directory, "browser.zip");
  const runtime = createLocalRuntime();
  const context = { actor: { kind: "operator", id: "browser-test-skill" }, session: randomUUID() };
  const allow = async binding => (binding.name === "local-browser" || binding.skill === "local-browser") &&
    await verifyAuthorization();
  const close = async () => {
    useSkillHome(null);
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await mkdir(root, { mode: 0o700 });
    await execute("/usr/bin/zip", ["-X", archive, "SKILL.md", "skill-harness.json", "scripts/open-page.mjs"],
      { cwd: appRoot, timeout: 5_000, maxBuffer: 4096 });
    useSkillHome(root);
    const installer = createSkillInstaller({
      root, authorize: allow, verifyAuthorization: allow, syntaxBackend: "local",
      checkSyntax: createSkillSyntaxValidator({ runtime, backend: "local" }),
    });
    const bytes = await readFile(archive);
    const staged = await installer.stage({ name: "local-browser", source: {
      kind: "zip", bytes, sha256: createHash("sha256").update(bytes).digest("hex"),
    } }, context);
    const { revision } = await installer.install({ stageId: staged.stageId }, context);
    return {
      async run(args, tools, onOperation, signal) {
        const script = await installer.resolveScript({ skill: "local-browser", revision, script: "open-page.mjs", args },
          { ...context, language: "javascript", backend: "local", scope: capabilities, signal });
        return runtime.run({ language: "javascript", runId: randomUUID(), source: script.source, skill: script.skill,
          input: script.input, tools, onOperation, signal });
      },
      revision,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

function desktopDriver(desktop, browser, verifyAuthorization, signal) {
  const context = { actor: { kind: "operator", id: "browser-test-window" }, backend: "local", runId: randomUUID(),
    verifyAuthorization, signal };
  const tools = desktop.operations.filter(item => capabilities.includes(item.name));
  let windowTarget;
  async function call(name, data) {
    const descriptor = tools.find(item => item.name === name);
    const args = descriptor.schema.parse(data);
    if (args.app && args.app !== tools.find(item => item.name === "computer.windows").schema.parse({ app: browser }).app) {
      throw browserFailure("test_browser_scope_changed");
    }
    const binding = await descriptor.prepare(args, context);
    if (binding.target) {
      const { pid, started, window } = binding.target;
      if (windowTarget && (pid !== windowTarget.pid || started !== windowTarget.started || window !== windowTarget.window)) {
        throw browserFailure("test_window_identity_changed");
      }
      windowTarget = { pid, started, window };
    }
    if (name === "computer.open" && (!windowTarget ||
        binding.appProcess?.pid !== windowTarget.pid || binding.appProcess?.started !== windowTarget.started)) {
      throw browserFailure("test_browser_process_changed");
    }
    return descriptor.run(args, { ...context, binding, approval: "owner-approved" });
  }
  return { tools, call };
}

export async function runNativeBrowserFixture({ browser, desktop, stillQualified, signal }, {
  fixtureFactory = startBrowserTestFixture,
  windowFactory = prepareFixtureWindow,
  skillFactory = prepareTestSkill,
} = {}) {
  const verify = async () => !signal?.aborted && await stillQualified();
  let fixture, window, owner, skill;
  let launched = false;
  let openedWindows = null;
  let result;
  const presses = [0, 0];
  const driver = desktopDriver(desktop, browser, verify, signal);
  try {
    skill = await skillFactory(verify).catch(() => { throw browserFailure("fixture_skill_unavailable"); });
    owner = await windowFactory().catch(() => { throw browserFailure("swift_fixture_helper_build_failed"); });
    fixture = await fixtureFactory();
    if (!await verify()) throw browserFailure("test_session_lost_before_launch");
    window = owner.start(browser, fixture.cases[0].url);
    const ready = await window.ready();
    if (ready.status !== "launched") throw browserFailure(ready.reason ?? "test_browser_launch_unconfirmed");
    launched = true;

    let observed;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      if (attempt) await delay(250, undefined, { signal });
      const listing = await driver.call("computer.windows", { app: browser });
      if (listing.status !== "confirmed") continue;
      openedWindows = listing.windows.length;
      if (listing.windows.length > 1) throw browserFailure("test_window_count_ambiguous");
      if (listing.windows.length === 0) continue;
      const initial = await driver.call("computer.observe", { window: listing.windows[0].window });
      if (initial.status === "confirmed" && initial.pageAccessibilityExposed &&
          initial.controls[0]?.title === fixture.cases[0].formTitle) {
        observed = listing.windows[0].window;
        break;
      }
    }
    if (!observed) throw browserFailure("fixture_page_not_observed");

    for (const [index, item] of fixture.cases.entries()) {
      let denied;
      const reply = await skill.run([browser, item.formTitle, button, item.expectedTitle], driver.tools,
        async ({ name, args, sequence }) => {
          if (!denied) {
            try {
              if (name === "computer.press" && ++presses[index] !== 1) throw browserFailure("fixture_repeated_press");
              const receipt = await driver.call(name, args);
              return receipt.status === "confirmed" ? { kind: "result", sequence, ok: true, value: receipt }
                : { kind: "result", sequence, ok: false, error: receipt.reason };
            } catch (error) {
              denied = error.browserFailure ? error.message : "fixture_operation_unavailable";
            }
          }
          return { kind: "result", sequence, ok: false, error: denied };
        }, signal);
      if (denied) throw browserFailure(denied);
      const receipt = fixture.receipts()[index];
      if (presses[index] !== 1 || receipt.attempts !== 1 || receipt.accepted !== 1) {
        throw browserFailure("fixture_submission_count_mismatch");
      }
      if (index === 0) {
        if (!reply.summary?.includes("Fresh page text:") || !reply.summary.includes("Fixture submission recorded.")) {
          throw browserFailure("fixture_confirmation_missing");
        }
        const page = await driver.call("computer.observe", { window: observed });
        const next = page.controls?.filter(control => control.role === "AXLink" && control.press &&
          [control.title, control.label].includes("Continue to case two"));
        if (page.status !== "confirmed" || next?.length !== 1) throw browserFailure("fixture_next_case_missing");
        await driver.call("computer.press", { window: observed, observation: page.observation, control: next[0].path });
        let nextReady = false;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (attempt) await delay(250, undefined, { signal });
          const updated = await driver.call("computer.observe", { window: observed });
          if (updated.status === "confirmed" && updated.controls[0]?.title === fixture.cases[1].formTitle) {
            nextReady = true;
            break;
          }
        }
        if (!nextReady) throw browserFailure("fixture_next_case_unconfirmed");
      } else if (!reply.summary?.includes("did not show the expected result page") ||
                 reply.summary.includes("Fresh page text:")) {
        throw browserFailure("fixture_mismatched_window_accepted");
      }
    }
    result = { status: "passed", revision: skill.revision, receipts: fixture.receipts() };
  } catch (error) {
    result = { status: "failed", reason: error.browserFailure ? error.message : "native_fixture_unavailable" };
  } finally {
    const cleanup = await Promise.allSettled([window?.close(), fixture?.close(), skill?.close()]);
    const closed = cleanup[0].value?.status;
    const confirmed = cleanup.every(item => item.status === "fulfilled") &&
      (!window || closed === "closed" || !launched && closed === "blocked");
    if (!confirmed) result = { status: "failed", reason: "native_fixture_cleanup_unconfirmed" };
    else {
      try { await owner?.dispose(); }
      catch { result = { status: "failed", reason: "native_fixture_helper_cleanup_failed" }; }
    }
    result = { ...result, openedWindows: launched || window && !confirmed ? openedWindows : 0, cleanupConfirmed: confirmed };
  }
  return result;
}
