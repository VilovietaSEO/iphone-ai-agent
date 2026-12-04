import assert from "node:assert/strict";
import { test } from "node:test";
import { checkArguments, classify, defaultPrograms, programName, providerOf, signIn } from "./cloud/site-command-rules.mjs";

const project = "/Users/someone/data/sites/acme-landing";
const refused = "refused";
const long = "x".repeat(401);

const table = [
  ["git", ["status"], "read"],
  ["git", ["log", "--oneline", "-5"], "read"],
  ["git", ["diff", "--stat"], "read"],
  ["git", ["branch"], "read"],
  ["git", ["remote", "-v"], "read"],
  ["git", ["--no-pager", "show", "HEAD"], "read"],
  ["git", ["init"], "local"],
  ["git", ["add", "."], "local"],
  ["git", ["commit", "-m", "First version of the page"], "local"],
  ["git", ["branch", "preview"], "local"],
  ["git", ["tag", "v1"], "local"],
  ["git", ["config", "user.name", "Site Builder"], "local"],
  ["git", ["config", "user.email", "builder@example.com"], "local"],
  ["git", ["remote", "add", "origin", "https://github.com/acme/landing.git"], "local"],
  ["git", ["remote", "set-url", "origin", "https://github.com/acme/landing"], "local"],
  ["git", ["remote", "add", "origin", "https://elsewhere.example/acme/landing.git"], "outward"],
  ["git", ["push", "-u", "origin", "main"], "outward"],
  ["git", ["push", "--follow-tags"], "outward"],
  ["git", ["pull"], "outward"],
  ["git", ["fetch", "origin"], "outward"],
  ["git", ["clone", "https://github.com/acme/../acme/landing.git"], "outward"],
  ["git", ["submodule", "update"], "outward"],
  ["git", ["--namespace", "status", "push", "origin", "main"], "outward"],
  ["git", ["push", "--force"], "destructive"],
  ["git", ["push", "-f", "origin", "main"], "destructive"],
  ["git", ["push", "--force-with-lease"], "destructive"],
  ["git", ["push", "--mirror"], "destructive"],
  ["git", ["push", "origin", "--delete", "preview"], "destructive"],
  ["git", ["push", "origin", ":preview"], "destructive"],
  ["git", ["push", "origin", "+main"], "destructive"],
  ["git", ["--namespace", "status", "push", "--force"], "destructive"],
  ["git", ["-C", "/tmp", "status"], refused],
  ["git", ["-C../other", "status"], refused],
  ["git", ["--git-dir=.other", "status"], refused],
  ["git", ["--work-tree", "elsewhere", "status"], refused],
  ["git", ["--exec-path=bin", "status"], refused],
  ["git", ["-c", "core.sshCommand=open", "fetch"], refused],
  ["git", ["--config-env=core.pager=PAGER", "log"], refused],
  ["git", ["clone", "--config", "core.fsmonitor=run", "https://github.com/acme/landing.git"], refused],
  ["git", ["fetch", "--upload-pack=run"], refused],
  ["git", ["push", "--receive-pack", "run"], refused],
  ["git", ["config", "core.hooksPath", "hooks"], refused],
  ["git", ["config", "--global", "user.name", "Site Builder"], refused],
  ["git", ["config", "user.name"], refused],
  ["git", ["--namespace", "x", "config", "core.hooksPath", "hooks"], refused],
  ["git", ["add", "/etc/hosts"], refused],
  ["git", ["add", "../other-project/index.html"], refused],
  ["git", ["add", project + "/index.html"], "local"],
  ["git", ["diff", "--output=/tmp/patch"], refused],
  ["git", ["bisect", "run", "npm", "test"], refused],
  ["git", ["bisect", "start"], "outward"],
  ["git", ["rebase", "--exec", "make", "main"], refused],
  ["git", ["rebase", "--exec=make", "main"], refused],
  ["git", ["rebase", "-x", "make", "main"], refused],
  ["git", ["rebase", "-ix", "make", "main"], refused],
  ["git", ["rebase", "main"], "outward"],
  ["git", ["filter-branch", "--tree-filter", "rm -f notes.txt", "HEAD"], refused],
  ["git", ["submodule", "foreach", "git", "pull"], refused],
  ["git", ["submodule", "--quiet", "foreach", "make"], refused],
  ["git", ["--namespace", "x", "rebase", "-x", "make"], refused],

  ["gh", ["auth", "status"], "read"],
  ["gh", ["repo", "view"], "read"],
  ["gh", ["repo", "list", "--limit", "5"], "read"],
  ["gh", ["run", "watch", "12"], "read"],
  ["gh", ["pr", "list"], "read"],
  ["gh", ["issue", "view", "3"], "read"],
  ["gh", ["search", "repos", "landing"], "read"],
  ["gh", ["api", "user", "--jq", ".login"], "read"],
  ["gh", ["api", "repos/acme/landing/pages", "-X", "POST"], "outward"],
  ["gh", ["api", "repos/acme/landing/pages", "-f", "source[branch]=main"], "outward"],
  ["gh", ["api", "repos/acme/landing", "--input=body.json"], "outward"],
  ["gh", ["repo", "create", "acme/landing", "--public", "--source", ".", "--push"], "outward"],
  ["gh", ["pr", "create", "--fill"], "outward"],
  ["gh", ["issue", "list", "--search", "delete"], "read"],
  ["gh", ["pr", "-R", "acme/landing", "view", "3"], "outward"],
  ["gh", ["repo", "delete", "acme/landing", "--yes"], "destructive"],
  ["gh", ["repo", "archive", "acme/landing"], "destructive"],
  ["gh", ["release", "delete", "v1"], "destructive"],
  ["gh", ["release", "-R", "acme/landing", "delete", "v1"], "destructive"],
  ["gh", ["secret", "delete", "DEPLOY_KEY"], "destructive"],
  ["gh", ["api", "repos/acme/landing", "-X", "DELETE"], "destructive"],
  ["gh", ["api", "repos/acme/landing", "--method=delete"], "destructive"],
  ["gh", ["api", "-XDELETE", "repos/acme/landing"], "destructive"],
  ["gh", ["auth", "login", "--web"], refused],
  ["gh", ["auth", "logout"], refused],
  ["gh", ["auth", "token"], refused],
  ["gh", ["auth", "refresh", "-s", "delete_repo"], refused],
  ["gh", ["auth", "--hostname", "github.com", "token"], refused],
  ["gh", ["auth", "status", "--show-token"], refused],
  ["gh", ["api", "/user"], refused],
  ["gh", ["api", "repos/acme/landing/issues", "-F", "body=@../notes.txt"], refused],
  ["gh", ["api", "repos/acme/landing/issues", "-F", "body=@/etc/hosts"], refused],
  ["gh", ["repo", "view", "https://github.com/acme/landing/../landing"], "read"],
  ["gh", ["alias", "set", "ship", "!make deploy"], refused],
  ["gh", ["alias", "list"], refused],
  ["gh", ["extension", "install", "acme/gh-ship"], refused],
  ["gh", ["extension", "exec", "ship"], refused],
  ["gh", ["ext", "list"], refused],

  ["vercel", ["whoami"], "read"],
  ["vercel", ["ls"], "read"],
  ["vercel", ["list", "acme-landing"], "read"],
  ["vercel", ["inspect", "https://acme-landing-abc123.vercel.app"], "read"],
  ["vercel", ["logs", "https://acme-landing-abc123.vercel.app"], "read"],
  ["vercel", ["teams", "ls"], "read"],
  ["vercel", ["project", "ls"], "read"],
  ["vercel", ["env", "ls"], "read"],
  ["vercel", ["domains", "ls"], "read"],
  ["vercel", ["--scope", "acme", "ls"], "read"],
  ["vercel", ["--version"], "read"],
  ["vercel", [], "outward"],
  ["vercel", ["--prod", "--yes"], "outward"],
  ["vercel", ["deploy", "--yes"], "outward"],
  ["vercel", ["link", "--yes", "--project", "acme-landing"], "outward"],
  ["vercel", ["env", "add", "API_URL", "production"], "outward"],
  ["vercel", ["--yes", "ls"], "outward"],
  ["vercel", ["remove", "acme-landing", "--yes"], "destructive"],
  ["vercel", ["rm", "acme-landing"], "destructive"],
  ["vercel", ["project", "rm", "acme-landing"], "destructive"],
  ["vercel", ["env", "rm", "API_URL"], "destructive"],
  ["vercel", ["domains", "rm", "acme.example"], "destructive"],
  ["vercel", ["alias", "rm", "acme.example"], "destructive"],
  ["vercel", ["--scope", "ls", "rm", "acme-landing"], "destructive"],
  ["vercel", ["--meta", "ls", "rm", "acme-landing"], "destructive"],
  ["vercel", ["deploy", "--cwd", "elsewhere"], refused],
  ["vercel", ["--cwd=elsewhere"], refused],
  ["vercel", ["deploy", "--local-config", "other.json"], refused],
  ["vercel", ["deploy", "--global-config=other"], refused],
  ["vercel", ["deploy", "/Users/someone/Documents"], refused],
  ["vercel", ["deploy", ".."], refused],

  ["netlify", ["status"], "read"],
  ["netlify", ["sites:list"], "read"],
  ["netlify", ["--version"], "read"],
  ["netlify", ["api", "getCurrentUser"], "read"],
  ["netlify", ["api", "listSites"], "read"],
  ["netlify", ["api", "createSite", "--data", "{}"], "outward"],
  ["netlify", ["api", "--data", "{}", "getSite"], "outward"],
  ["netlify", ["api", "deleteSite", "--data", "{}"], "destructive"],
  ["netlify", ["deploy", "--dir", "."], "outward"],
  ["netlify", ["deploy", "--prod", "--dir=."], "outward"],
  ["netlify", ["sites:create", "--name", "acme-landing"], "outward"],
  ["netlify", [], "outward"],
  ["netlify", ["sites:delete", "0d3a9d7f"], "destructive"],
  ["netlify", ["env:unset", "API_URL"], "destructive"],
  ["netlify", ["--filter", "web", "sites:delete", "0d3a9d7f"], "destructive"],
  ["netlify", ["deploy", "--cwd", "elsewhere"], refused],
  ["netlify", ["deploy", "--local-config=other"], refused],
  ["netlify", ["deploy", "--global-config", "other"], refused],
  ["netlify", ["deploy", "--dir", "../other-project"], refused],

  ["wrangler", ["--help"], "read"],
  ["wrangler", ["-h"], "read"],
  ["wrangler", ["help"], "read"],
  ["wrangler", ["--version"], "read"],
  ["wrangler", ["pages", "--help"], "read"],
  ["wrangler", ["whoami"], "outward"],
  ["wrangler", ["pages", "deploy", "."], "outward"],
  ["wrangler", ["pages", "deploy", "--help", "."], "outward"],
  ["wrangler", ["--help", "pages"], "outward"],
  ["wrangler", ["pages", "deploy", "/Users/someone/Documents"], refused],
  ["npm", ["install", "https://registry.example/a/../b.tgz"], "outward"],
  ["git", ["push", "--help"], "read"],
  ["gh", ["repo", "--help"], "read"],
  ["git", Array.from({ length: 41 }, () => "a"), refused],
  ["git", ["commit", "-m", long], refused],
  ["git", ["commit", "-m", "x".repeat(400)], "local"],
];

test("every command in the table is refused for its arguments or sorted into the class the rules give it", () => {
  assert.ok(table.length >= 40);
  for (const [program, args, expected] of table) {
    const line = `${program} ${args.length > 12 ? args.length + " arguments" : args.map(arg => arg.slice(0, 60)).join(" ")}`;
    const problem = checkArguments(program, args, project);
    if (expected === refused) {
      assert.equal(typeof problem, "string", `${line} should be refused`);
      assert.ok(problem.length > 20 && problem.endsWith("."), `${line} is refused in a plain sentence`);
    } else {
      assert.equal(problem, null, `${line} should not be refused`);
      assert.equal(classify(program, args), expected, line);
    }
  }
});

test("each of the four default programs has a command in each of the four classes", () => {
  for (const program of defaultPrograms) {
    const seen = new Set(table.filter(([name, , expected]) => name === program && expected !== refused).map(([, , expected]) => expected));
    const wanted = program === "git" ? ["read", "local", "outward", "destructive"] : ["read", "outward", "destructive"];
    assert.deepEqual(wanted.filter(kind => !seen.has(kind)), [], program);
    assert.ok(table.some(([name, , expected]) => name === program && expected === refused), `${program} has a refused argument in the table`);
  }
});

test("an https address is allowed where the same text as a path would be refused", () => {
  assert.equal(checkArguments("git", ["clone", "https://github.com/acme/../acme/landing.git"], project), null);
  assert.match(checkArguments("git", ["clone", "github.com/acme/../acme/landing.git"], project), /outside the project folder/);
  assert.equal(checkArguments("vercel", ["inspect", "https://acme-landing-abc123.vercel.app/a/../b"], project), null);
  assert.match(checkArguments("vercel", ["inspect", "http://acme-landing-abc123.vercel.app/a/../b"], project), /outside the project folder/);
  assert.match(checkArguments("gh", ["repo", "clone", "acme/landing", "--", "--depth=/tmp"], project), /outside the project folder/);
  assert.match(checkArguments("gh", ["repo", "create", "--homepage=https://acme.example/a/../b"], project), /outside the project folder/,
    "only a whole argument that is an https address is let through");
});

test("a command that would let a program run other programs is refused in the same words, and the same subcommand without that part is not", () => {
  const runsOthers = "That command can run other programs, so it is not available here.";
  for (const [program, args] of [["gh", ["alias", "set", "ship", "!make deploy"]], ["gh", ["extension", "install", "acme/gh-ship"]], ["gh", ["extensions", "list"]],
    ["git", ["bisect", "run", "make"]], ["git", ["rebase", "--exec", "make"]], ["git", ["rebase", "--ex=make"]], ["git", ["rebase", "-x", "make"]],
    ["git", ["filter-branch", "--msg-filter", "cat"]], ["git", ["submodule", "foreach", "--recursive", "make"]]]) {
    assert.equal(checkArguments(program, args, project), runsOthers, `${program} ${args.join(" ")}`);
  }
  for (const [program, args] of [["git", ["bisect", "good"]], ["git", ["rebase", "--onto", "main", "preview"]], ["git", ["rebase", "-Xours", "main"]], ["git", ["submodule", "status"]],
    ["git", ["commit", "-m", "Explain the alias and the extension"]], ["gh", ["repo", "view", "acme/extension"]]]) {
    assert.equal(checkArguments(program, args, project), null, `${program} ${args.join(" ")}`);
  }
});

test("a program the rules do not know is outward whatever its arguments, apart from asking for its help or version", () => {
  for (const args of [["status"], ["list"], ["whoami"], ["ls"], ["--dry-run"], [], ["help", "deploy"], ["deploy", "-h"]]) {
    assert.equal(classify("wrangler", args), "outward", args.join(" "));
  }
  for (const args of [["--help"], ["-h"], ["help"], ["--version"], ["deploy", "--help"]]) assert.equal(classify("wrangler", args), "read", args.join(" "));
  assert.equal(classify("constructor", ["status"]), "outward");
});

test("neonctl and supabase are consequential for anything but asking for their help or version", () => {
  assert.equal(classify("neonctl", ["projects", "delete", "x"]), "outward");
  assert.equal(classify("supabase", ["db", "reset"]), "outward");
  for (const program of ["neonctl", "supabase"]) {
    assert.equal(classify(program, ["--version"]), "read");
    assert.equal(classify(program, ["--help"]), "read");
  }
});

test("the default programs, the name pattern, the providers and the sign-in table are what the site tools rely on", () => {
  assert.deepEqual(defaultPrograms, ["git", "gh", "vercel", "netlify"]);
  for (const name of ["git", "gh", "wrangler", "aws", "7z", "g++", "python3.12", "b2", "a".repeat(40)]) assert.match(name, programName);
  for (const name of ["", "Git", "-rf", ".hidden", "bin/sh", "/bin/sh", "a b", "a".repeat(41), "../gh", "gH"]) assert.doesNotMatch(name, programName);
  assert.deepEqual(["git", "gh", "vercel", "netlify", "wrangler"].map(providerOf), ["github", "github", "vercel", "netlify", "wrangler"]);
  assert.deepEqual(signIn.github, { program: "gh", start: ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"], read: ["auth", "status"], account: ["api", "user", "--jq", ".login"] });
  assert.deepEqual(signIn.vercel, { program: "vercel", start: ["login"], read: ["whoami"], account: ["whoami"] });
  assert.deepEqual(signIn.netlify, { program: "netlify", start: ["login"], read: ["api", "getCurrentUser"] });
  for (const service of Object.values(signIn)) assert.equal(classify(service.program, service.read), "read", `${service.program} checks its sign-in with a reading command`);
  assert.equal(checkArguments(signIn.github.program, signIn.github.read, project), null);
  assert.equal(checkArguments(signIn.github.program, signIn.github.account, project), null);
  assert.match(checkArguments(signIn.github.program, signIn.github.start, project), /site_connect/, "the sign-in itself never goes through the command tool");
});

test("git commands that hand work to another program are refused whatever else is on the line", () => {
  for (const args of [["difftool"], ["mergetool"], ["push", "--exec=anything", "origin"], ["fetch", "--exec", "anything"], ["grep", "-O", "word"], ["grep", "-nO", "word"], ["diff", "--extcmd=anything"]]) {
    assert.equal(checkArguments("git", args, "/tmp/project"), "That command can run other programs, so it is not available here.", args.join(" "));
  }
  assert.equal(checkArguments("git", ["grep", "-n", "word"], "/tmp/project"), null);
});
