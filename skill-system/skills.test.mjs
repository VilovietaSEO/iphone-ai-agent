import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, stat, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canDraftSkills, draftSkill, loadSkill, skillCatalog, skillDraftSchema, skillFolder, skillTools, useSkillHome } from "./skills.mjs";

const steps = "Purpose\n\nSend each client a one-page report every Friday.\n\n1. Read the week's mail and Slack for that client.\n2. List what was finished, what is waiting on them and what is next.\n3. Save it as a draft reply in the client's thread and tell Alex it is ready.";

test("a skill the assistant saves joins the catalog, loads like a built-in one, and can be replaced and removed", async () => {
  assert.deepEqual(skillTools(), [], "with no folder of its own the assistant is not offered the tools");
  const builtIn = (await skillCatalog()).map(skill => skill.name);
  const dir = join(await mkdtemp(join(tmpdir(), "aa-skills-")), "skills");
  useSkillHome(dir);
  try {
    assert.deepEqual((await skillCatalog()).map(skill => skill.name), builtIn, "a folder that does not exist yet changes nothing");
    const [save, remove] = skillTools();
    assert.equal(save.write, true);
    assert.equal(save.outward, undefined, "saving a skill is his assistant's own note, checked only when outside content was read in the turn");
    const description = "Write the Friday client report: what was finished, what is waiting on the client and what is next. Use when Alex asks for a client report or weekly update.";
    assert.match((await save.run({ name: "executive-assistant", description, instructions: steps })).error, /built-in/);
    assert.equal((await save.run({ name: "weekly-client-report", description, instructions: steps, tools: ["gmail_search_messages"] })).saved, "weekly-client-report");

    const mine = (await skillCatalog()).find(skill => skill.name === "weekly-client-report");
    assert.deepEqual(mine, { name: "weekly-client-report", description, manual: false, tools: ["gmail_search_messages"], own: true });
    assert.equal((await skillCatalog()).length, builtIn.length + 1);
    const loaded = await loadSkill.run({ skill: "weekly-client-report" });
    assert.match(loaded.guidance, /^---\nname: weekly-client-report\n/);
    assert.match(loaded.guidance, /Save it as a draft reply/);
    assert.match((await loadSkill.run({ skill: "executive-assistant" })).guidance, /Rundown/, "built-in skills still load");
    assert.ok((await loadSkill.run({ skill: "weekly-client-report", resource: "../../servers.json" })).error);

    const again = await save.run({ name: "weekly-client-report", description, instructions: steps + "\n4. Keep it under one page." });
    assert.equal(again.replaced, true);
    assert.match(await readFile(join(dir, "weekly-client-report", "SKILL.md"), "utf8"), /Keep it under one page/);
    assert.ok(save.schema.safeParse({ name: "Weekly Report", description, instructions: steps }).error, "a name is lower-case words joined by hyphens");

    assert.match((await remove.run({ name: "executive-assistant" })).error, /Built-in skills cannot be removed/);
    assert.deepEqual(await remove.run({ name: "weekly-client-report" }), { removed: "weekly-client-report" });
    assert.deepEqual((await skillCatalog()).map(skill => skill.name), builtIn);
    assert.ok((await loadSkill.run({ skill: "executive-assistant" })).guidance, "removing never touches a built-in skill");
  } finally {
    useSkillHome(null);
  }
});

test("the built-in skill-maker is listed and tells the assistant how to write a skill before it saves one", async () => {
  const listed = (await skillCatalog()).find(skill => skill.name === "skill-maker");
  assert.match(listed.description, /make a skill[\s\S]*before every skill_save/);
  assert.equal(listed.own, undefined);
  const { guidance } = await loadSkill.run({ skill: "skill-maker" });
  const headings = [...guidance.matchAll(/^## (.+)$/gm)].map(match => match[1]);
  assert.deepEqual(headings, ["Purpose", "Identity", "Instruction", "Format for Skill Output", "Workflow", "Final Verification", "Wrap-Up"]);
  for (const name of ["skill_save", "skill_remove", "search_tools", "load_skill", "goal_start", "goal_notes_append"]) assert.ok(guidance.includes("`" + name + "`"), name);
  assert.ok(guidance.length < 20_000, "it fits the limit it sets for the skills it writes");
  useSkillHome(join(await mkdtemp(join(tmpdir(), "aa-skills-")), "skills"));
  try {
    assert.match(skillTools()[0].description, /Load the skill-maker skill first and follow it/);
  } finally {
    useSkillHome(null);
  }
});

test("a drafted skill waits as a file for Alex and becomes a skill only when he approves it", async () => {
  assert.equal(canDraftSkills(), false);
  const base = await mkdtemp(join(tmpdir(), "aa-skills-"));
  useSkillHome(join(base, "skills"));
  try {
    const before = (await skillCatalog()).map(skill => skill.name);
    const draft = { name: "weekly-client-report", description: "Write the Friday client report: what was finished, what is waiting on the client and what is next.",
      instructions: `# Weekly client report\n\n## Purpose\n\n${steps}`, tools: ["gmail_search_messages"], why: "I wrote this report by hand for three clients on each of the last three Fridays." };
    assert.ok(skillDraftSchema.safeParse(draft).success);
    assert.match((await draftSkill({ ...draft, name: "executive-assistant" })).error, /built-in/);
    const drafted = await draftSkill(draft);
    assert.equal(drafted.title, "Skill draft: weekly-client-report");
    assert.match(drafted.markdown, /^# Skill draft: weekly-client-report\n\n\*\*When it would be used:\*\* Write the Friday[\s\S]*\*\*Why I am suggesting it:\*\* I wrote this report by hand[\s\S]*\n## Weekly client report\n\n### Purpose/);
    assert.ok(drafted.markdown.length <= 8000, "the file fits what one unprompted text can carry");
    assert.match((await draftSkill({ ...draft, name: "long-one", description: "d".repeat(900), instructions: "x".repeat(7600) })).error, /too long to send as a draft/);
    assert.deepEqual((await skillCatalog()).map(skill => skill.name), before, "a draft is not a skill: it is not listed and cannot be loaded");
    assert.ok((await loadSkill.run({ skill: "weekly-client-report" })).error);

    const tools = Object.fromEntries(skillTools().map(tool => [tool.name, tool]));
    assert.deepEqual([tools.skill_draft_approve.write, tools.skill_draft_approve.outward], [true, true], "approving always waits for Alex to say so");
    const listed = await tools.skill_drafts.run({});
    assert.deepEqual(listed.drafts.map(item => [item.name, item.why]), [["weekly-client-report", draft.why]]);
    assert.match((await tools.skill_drafts.run({ name: "weekly-client-report" })).instructions, /^# Weekly client report/);
    for (const name of ["second-draft", "third-draft"]) assert.equal((await draftSkill({ ...draft, name })).drafted, name);
    assert.match((await draftSkill({ ...draft, name: "fourth-draft" })).error, /3 drafts are already waiting/);
    assert.deepEqual(await tools.skill_draft_discard.run({ name: "second-draft" }), { discarded: "second-draft" });
    assert.ok((await tools.skill_draft_discard.run({ name: "second-draft" })).error);

    assert.equal((await tools.skill_draft_approve.run({ name: "weekly-client-report" })).saved, "weekly-client-report");
    const saved = (await skillCatalog()).find(skill => skill.name === "weekly-client-report");
    assert.deepEqual([saved.description, saved.tools, saved.own], [draft.description, ["gmail_search_messages"], true]);
    const guidance = (await loadSkill.run({ skill: "weekly-client-report" })).guidance;
    assert.match(guidance, /^---\nname: weekly-client-report\n[\s\S]*\n---\n\n# Weekly client report\n/);
    assert.doesNotMatch(guidance, /why:/, "the note to Alex is not part of the saved skill");
    assert.deepEqual((await tools.skill_drafts.run({})).drafts.map(item => item.name), ["third-draft"], "an approved draft stops waiting");
    assert.match((await draftSkill(draft)).error, /already have a skill by that name/);
  } finally {
    useSkillHome(null);
  }
});

test("every built-in skill is self-contained: its links are relative, stay inside its folder, and point at files that exist", async () => {
  const skills = fileURLToPath(new URL("../skills/", import.meta.url));
  const text = /\.(?:md|html|ts|js|mjs|css|json|sh|py)$/;
  const walk = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(entry =>
    (entry.isDirectory() ? walk(resolve(dir, entry.name)) : [resolve(dir, entry.name)])))).flat();
  const holdsSkill = async dir => Boolean(await stat(resolve(dir, "SKILL.md")).catch(() => null));
  const folders = async dir => (await readdir(dir, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => resolve(dir, entry.name));
  const roots = [];
  const problems = [];
  let links = 0;
  for (const folder of await folders(skills)) {
    if (await holdsSkill(folder)) roots.push(folder);
    else for (const inner of await folders(folder)) {
      if (await holdsSkill(inner)) roots.push(inner);
      else problems.push(`${relative(skills, inner)}: a folder in a group folder that is not a skill`);
    }
  }
  assert.deepEqual(roots.map(root => basename(root)).sort(), (await skillCatalog()).map(skill => skill.name), "the check walks every built-in skill, at either depth");
  assert.ok(roots.some(root => dirname(root) !== resolve(skills)), "at least one built-in skill sits in a group folder");
  for (const root of roots) {
    for (const file of await walk(root)) {
      if (!text.test(file) || file.endsWith(".min.js")) continue;
      const body = await readFile(file, "utf8");
      const name = relative(skills, file);
      if (/\/Users\/|~\/\.(?:codex|claude)|file:\/\//.test(body)) problems.push(`${name}: names a path on one particular computer`);
      if (!file.endsWith(".md")) continue;
      for (const [, target] of body.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/^(?:https?:|mailto:|data:|#)/.test(target)) continue;
        const path = target.split("#")[0].split("?")[0];
        if (!path) continue;
        links++;
        const full = resolve(dirname(file), path);
        if (!full.startsWith(root + sep)) problems.push(`${name}: ${target} points outside the skill`);
        else if (!await stat(full).catch(() => null)) problems.push(`${name}: ${target} does not exist`);
      }
    }
  }
  assert.deepEqual(problems, []);
  assert.ok(links > 250, "the check really followed the links");
  const script = await loadSkill.run({ skill: "cloud-site", resource: "scripts/verify_deploy.mjs" });
  assert.ok(script.guidance?.length > 100, "a skill's scripts and templates can be read as well as its guides");
  assert.ok((await loadSkill.run({ skill: "cloud-site", resource: "templates/facts.json" })).guidance);
});

test("a skill can sit one level down in a group folder: it is listed with its group, loads, reads its own reference files, and cannot reach into a sibling skill", async () => {
  const builtIn = await skillCatalog();
  const grouped = builtIn.find(skill => skill.name === "make-pr");
  assert.equal(grouped.group, "dev");
  assert.equal(builtIn.find(skill => skill.name === "distill-durable-memory").group, "system");
  assert.equal(builtIn.find(skill => skill.name === "executive-assistant").group, "system");
  assert.equal((await loadSkill.run({ skill: "self-upkeep" })).skill, "self-upkeep");
  assert.ok(grouped.tools.includes("site_command"));
  assert.equal(Object.hasOwn(builtIn.find(skill => skill.name === "data-viz"), "group"), false, "a skill directly under the root has no group");
  assert.ok(!builtIn.some(skill => skill.name === "dev"), "a group folder is not a skill");
  assert.match((await loadSkill.run({ skill: "make-pr" })).guidance, /^---\nname: make-pr\n[\s\S]*\n# Make PR\n/);
  assert.match((await loadSkill.run({ skill: "make-pr", resource: "references/pr-standard.md" })).guidance, /Practical PR Standard/);
  assert.ok((await loadSkill.run({ skill: "make-pr", resource: "scripts/collect_pr_context.py" })).guidance.length > 100);
  assert.equal(await skillFolder("make-pr"), await realpath(fileURLToPath(new URL("../skills/dev/make-pr", import.meta.url))));
  assert.equal(await skillFolder("dev"), "", "a group folder is never handed out as a skill's folder");
  assert.ok((await loadSkill.run({ skill: "dev", resource: "make-pr/SKILL.md" })).error, "a skill cannot be read through its group");
  assert.ok((await loadSkill.run({ skill: "make-pr", resource: "../make-release/SKILL.md" })).error);

  const dir = join(await mkdtemp(join(tmpdir(), "aa-skills-")), "skills");
  const description = "Write the release notes for a client project from its merged work. Use when Alex asks for release notes or a summary of what shipped.";
  const written = async (folder, name, body = "Write the notes.") => {
    await mkdir(join(dir, folder, "references"), { recursive: true });
    await writeFile(join(dir, folder, "SKILL.md"), `---\nname: ${name}\ndescription: "${description}"\n---\n\n${body}\n`);
  };
  await written("client-work/release-notes", "release-notes");
  await written("client-work/status-report", "status-report");
  await written("client-work/make-pr", "make-pr", "An owner-written copy.");
  await written("client-work/wrong-name", "another-name");
  await written("plain-skill", "plain-skill");
  await writeFile(join(dir, "client-work", "release-notes", "references", "tone.md"), "Plain words, one line per change.");
  await writeFile(join(dir, "client-work", "status-report", "private.md"), "Only the status report reads this.");
  await symlink(join(dir, "client-work", "status-report", "private.md"), join(dir, "client-work", "release-notes", "borrowed.md"));
  useSkillHome(dir);
  try {
    const mine = (await skillCatalog()).filter(skill => skill.own);
    assert.deepEqual(mine.map(skill => [skill.name, skill.group]), [["plain-skill", undefined], ["release-notes", "client-work"], ["status-report", "client-work"]],
      "nested skills of his own are listed with their group, and one whose name is not its folder's is left out");
    assert.equal((await skillCatalog()).length, builtIn.length + 3);
    assert.equal((await skillCatalog()).find(skill => skill.name === "make-pr").own, undefined, "a built-in skill is found before an owner-written one of the same name");
    assert.match((await loadSkill.run({ skill: "make-pr" })).guidance, /# Make PR/);
    assert.match((await loadSkill.run({ skill: "release-notes" })).guidance, /Write the notes\./);
    assert.equal((await loadSkill.run({ skill: "release-notes", resource: "references/tone.md" })).guidance, "Plain words, one line per change.");
    assert.equal(await skillFolder("release-notes"), await realpath(join(dir, "client-work", "release-notes")));
    assert.equal((await loadSkill.run({ skill: "status-report", resource: "private.md" })).guidance, "Only the status report reads this.");
    assert.deepEqual(await loadSkill.run({ skill: "release-notes", resource: "borrowed.md" }), { error: "That reference is unavailable." },
      "a link that climbs from one skill into its sibling is refused, though both sit in the same group folder");
    assert.ok((await loadSkill.run({ skill: "release-notes", resource: "../status-report/private.md" })).error);
    assert.ok((await loadSkill.run({ skill: "client-work", resource: "status-report/private.md" })).error);

    const [save, remove] = skillTools();
    assert.match((await save.run({ name: "client-work", description, instructions: steps })).error, /group of your skills/, "saving never turns a group folder into a skill");
    assert.equal((await save.run({ name: "weekly-client-report", description, instructions: steps })).saved, "weekly-client-report");
    assert.ok(await stat(join(dir, "weekly-client-report", "SKILL.md")), "a saved skill is written directly under the skill home, in no group");
    assert.equal((await skillCatalog()).find(skill => skill.name === "weekly-client-report").group, undefined);
    assert.match((await remove.run({ name: "client-work" })).error, /No skill of your own has that name/, "a group folder cannot be removed as if it were a skill");
    assert.deepEqual(await remove.run({ name: "status-report" }), { removed: "status-report" });
    assert.deepEqual((await skillCatalog()).filter(skill => skill.own).map(skill => skill.name), ["plain-skill", "release-notes", "weekly-client-report"]);
  } finally {
    useSkillHome(null);
  }
});

test("a skill can name the model that does its work: the catalog carries it, skill_save writes it, and a draft keeps it through approval", async () => {
  const base = await mkdtemp(join(tmpdir(), "aa-skills-"));
  const dir = join(base, "skills");
  useSkillHome(dir);
  try {
    const description = "Design a landing page from a brief: layout, type and colour. Use when Alex asks for a page design or a redesign of one.";
    const written = async (name, model) => {
      await mkdir(join(dir, name), { recursive: true });
      await writeFile(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: "${description}"\n${model === undefined ? "" : `model: ${model}\n`}---\n\nDesign the page.\n`);
    };
    await written("page-design", "anthropic/claude-design-1");
    await written("plain-design");
    await written("venice-design", "venice:glm-5-3-flash-uncensored");
    await written("loud-design", "\"Not A Model\"");
    await written("list-design", "[anthropic/claude-design-1]");
    await written("long-design", `anthropic/${"m".repeat(90)}`);
    const found = Object.fromEntries((await skillCatalog()).filter(skill => skill.own).map(skill => [skill.name, skill.model]));
    assert.deepEqual(found, { "list-design": undefined, "long-design": undefined, "loud-design": undefined, "page-design": "anthropic/claude-design-1", "plain-design": undefined, "venice-design": "venice:glm-5-3-flash-uncensored" },
      "a model in the front matter is listed, and anything that is not a model name is ignored while the skill still loads");
    assert.equal(Object.hasOwn((await skillCatalog()).find(skill => skill.name === "plain-design"), "model"), false);
    assert.ok((await skillCatalog()).filter(skill => !skill.own).every(skill => skill.model === undefined), "no built-in skill names a model, so each runs on the usual one");

    const tools = Object.fromEntries(skillTools().map(tool => [tool.name, tool]));
    assert.ok(tools.skill_save.schema.safeParse({ name: "site-design", description, instructions: steps, model: "openai/gpt-design:nitro" }).success);
    assert.ok(tools.skill_save.schema.safeParse({ name: "site-design", description, instructions: steps }).success, "a model is optional");
    assert.ok(tools.skill_save.schema.safeParse({ name: "site-design", description, instructions: steps, model: "the strong one" }).error);
    assert.equal((await tools.skill_save.run({ name: "site-design", description, instructions: steps, model: "openai/gpt-design:nitro" })).saved, "site-design");
    assert.match(await readFile(join(dir, "site-design", "SKILL.md"), "utf8"), /^---\nname: site-design\ndescription: [^\n]+\nmodel: openai\/gpt-design:nitro\n---\n/);
    assert.equal((await skillCatalog()).find(skill => skill.name === "site-design").model, "openai/gpt-design:nitro", "the saved model reads back");
    assert.equal((await tools.skill_save.run({ name: "site-design", description, instructions: steps })).replaced, true);
    assert.equal((await skillCatalog()).find(skill => skill.name === "site-design").model, undefined, "saving it again without a model puts it back on the usual model");

    const draft = { name: "brand-design", description, instructions: `# Brand design\n\n## Purpose\n\n${steps}`, model: "anthropic/claude-design-1",
      why: "He asked for brand boards three times this month and each time wanted a stronger model on it." };
    assert.ok(skillDraftSchema.safeParse(draft).success);
    assert.ok(skillDraftSchema.safeParse({ ...draft, model: "simple-model" }).success);
    assert.ok(skillDraftSchema.safeParse({ ...draft, model: "not a model" }).error);
    const drafted = await draftSkill(draft);
    assert.match(drafted.markdown, /\*\*Why I am suggesting it:\*\* He asked[^\n]+\n\n\*\*Model it would use:\*\* anthropic\/claude-design-1\n\n---\n/);
    assert.doesNotMatch((await draftSkill({ ...draft, name: "other-design", model: undefined })).markdown, /Model it would use/);
    assert.equal((await tools.skill_drafts.run({ name: "brand-design" })).model, "anthropic/claude-design-1");
    assert.equal((await tools.skill_draft_approve.run({ name: "brand-design" })).saved, "brand-design");
    assert.equal((await skillCatalog()).find(skill => skill.name === "brand-design").model, "anthropic/claude-design-1", "the model he was shown in the draft is the one the approved skill uses");
  } finally {
    useSkillHome(null);
  }
});
