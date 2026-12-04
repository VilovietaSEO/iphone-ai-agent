import { isAbsolute, relative, resolve, sep } from "node:path";

export const defaultPrograms = ["git", "gh", "vercel", "netlify"];
export const programName = /^[a-z0-9][a-z0-9._+-]{0,39}$/;
export const providerOf = program => (program === "git" || program === "gh" ? "github" : program);
export const signIn = {
  github: { program: "gh", start: ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"], read: ["auth", "status"], account: ["api", "user", "--jq", ".login"] },
  vercel: { program: "vercel", start: ["login"], read: ["whoami"], account: ["whoami"] },
  netlify: { program: "netlify", start: ["login"], read: ["api", "getCurrentUser"] },
};

const webAddress = text => /^https:\/\/\S+$/.test(text) && URL.canParse(text);
const pieces = arg => [arg, arg.slice(arg.indexOf("=") + 1)].flatMap(piece => [piece, piece.replace(/^@/, "")]);
export const placesNamed = args => args.flatMap(pieces).filter(piece => piece && !webAddress(piece));
const leaves = (piece, projectDir) => {
  if (webAddress(piece)) return false;
  if (piece.split(/[\\/]/).includes("..")) return true;
  if (!isAbsolute(piece)) return false;
  const away = relative(resolve(projectDir), resolve(piece));
  return away === ".." || away.startsWith(".." + sep) || isAbsolute(away);
};
const begins = (args, options) => args.some(arg => options.some(option => arg.startsWith(option)));
const gitEscapes = ["-C", "--git-dir", "--work-tree", "--exec-path", "-c", "--config", "--upload-pack", "--receive-pack"];
const folderEscapes = ["--cwd", "--local-config", "--global-config"];
const runsOthers = "That command can run other programs, so it is not available here.";
const rebaseRuns = /^(?:--ex(?:e|ec)?(?:=|$)|-[a-zA-Z]*x)/;

export function checkArguments(program, args, projectDir) {
  if (args.length > 40) return "A command takes at most 40 arguments.";
  if (args.some(arg => arg.length > 400)) return "An argument is longer than 400 characters.";
  if (args.some(arg => arg.includes("\0"))) return "An argument holds a character a command cannot take.";
  if (args.some(arg => pieces(arg).some(piece => leaves(piece, projectDir)))) return "An argument points outside the project folder. Commands work only inside the project or on an https address, and a gh api path is written without its leading slash.";
  if (program === "git") {
    if (begins(args, gitEscapes)) return "That git option moves git out of the project folder or names another program to run, so it is not allowed.";
    if (runs("git", args, "config") && !(args.length === 3 && args[0] === "config" && /^user\.(?:name|email)$/.test(args[1]) && !args[2].startsWith("-"))) {
      return "git config can only set user.name or user.email for this project.";
    }
    if (runs("git", args, "filter-branch") || (runs("git", args, "bisect") && args.includes("run")) || (runs("git", args, "submodule") && args.includes("foreach")) ||
        (runs("git", args, "rebase") && args.some(arg => rebaseRuns.test(arg))) || runs("git", args, "difftool") || runs("git", args, "mergetool") ||
        args.some(arg => /^--(?:exec|extcmd|open-files-in-pager)(?:=|$)/.test(arg)) || (runs("git", args, "grep") && args.some(arg => /^-[a-zA-Z]*O/.test(arg)))) return runsOthers;
  }
  if ((program === "vercel" || program === "netlify") && begins(args, folderEscapes)) return "That option moves the program out of the project folder, so it is not allowed.";
  if (program === "gh" && ["alias", "extension", "extensions", "ext"].some(word => runs("gh", args, word))) return runsOthers;
  if (program === "gh" && runs("gh", args, "auth")) {
    if (args.some(arg => ["login", "logout", "token", "refresh"].includes(arg))) return "Signing in and out goes through site_connect, and a token is never printed.";
    if (args.some(arg => arg.startsWith("--show-token") || /^-[a-zA-Z]*t/.test(arg))) return "A token is never printed.";
  }
  return null;
}

const leading = {
  git: { plain: ["--no-pager", "-P"] },
  vercel: { valued: ["--scope", "-S", "--team", "-T", "--token", "-t"], plain: ["--debug", "-d", "--no-color"] },
  netlify: { valued: ["--auth", "--filter"], plain: ["--debug"] },
};

function shape(program, args) {
  const { valued = [], plain = [] } = leading[program] ?? {};
  let at = 0;
  let clean = true;
  while (at < args.length && args[at].startsWith("-")) {
    if (valued.includes(args[at])) at++;
    else if (!plain.includes(args[at]) && !valued.some(option => args[at].startsWith(option + "="))) clean = false;
    at++;
  }
  const rest = args.slice(at + 1);
  const later = rest.filter(arg => !arg.startsWith("-"));
  return { sub: args[at], next: rest[0], rest, later, clean, verbs: later.slice(0, rest[0]?.startsWith("-") ? 2 : 1) };
}

function runs(program, args, word) {
  const { sub, clean } = shape(program, args);
  return clean ? sub === word : args.includes(word);
}

const forced = arg => /^(?:--force|--mirror|--delete|--prune|-[a-zA-Z]*[fd]|[:+])/.test(arg);
const githubAddress = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?:\.git)?\/?$/;
const apiChanges = ["--method", "-X", "-f", "-F", "--field", "--raw-field", "--input"];
const apiDeletes = args => args.some((arg, at) => {
  const method = /^(?:-X|--method)(?:=?(.+))?$/.exec(arg);
  return method && (method[1] ?? args[at + 1] ?? "").toUpperCase() === "DELETE";
});
function apiMayWrite(args) {
  const methods = args.flatMap((arg, index) => {
    const match = /^(?:-X|--method)(?:=?(.+))?$/.exec(arg);
    return match ? [(match[1] ?? args[index + 1] ?? "").toUpperCase()] : [];
  });
  return methods.length ? methods.some(method => !["GET", "HEAD", "OPTIONS"].includes(method)) : begins(args, apiChanges);
}

const ghReads = { auth: ["status"], repo: ["view", "list"], run: ["list", "view", "watch"], pr: ["list", "view"], issue: ["list", "view"] };
const vercelLists = ["teams", "team", "project", "projects", "env", "domains", "domain"];

function nonPreviewVercelTarget(args) {
  return args.some((arg, index) => {
    if (arg === "--target") return args[index + 1] !== "preview";
    return arg.startsWith("--target=") && arg !== "--target=preview";
  });
}

export function canPublishProduction(program, args) {
  const { sub, next, clean } = shape(program, args);
  if (program === "git") return runs("git", args, "push");
  if (program === "gh") {
    if (runs("gh", args, "api")) return apiMayWrite(args);
    return runs("gh", args, "pr") && args.includes("merge") || runs("gh", args, "repo") && args.includes("sync") ||
      runs("gh", args, "workflow") && args.includes("run");
  }
  if (program === "vercel") return sub === "promote" || sub === "rollback" || sub === "alias" && !["ls", "list"].includes(next) ||
    args.some(arg => /^--prod(?:=|$)/.test(arg)) || nonPreviewVercelTarget(args);
  if (program === "netlify") {
    if (runs("netlify", args, "api")) return !clean || !/^(?:get|list)[A-Za-z]*$/.test(next ?? "");
    if (runs("netlify", args, "deploy")) return args.some(arg => /^--prod(?:=|$)|^--prod-if-unlocked(?:=|$)|^-[a-z]*p[a-z]*$/.test(arg));
  }
  return false;
}

export function previewGrantFor(program, args) {
  const { sub, clean } = shape(program, args);
  if (!clean || canPublishProduction(program, args)) return undefined;
  if (program === "vercel" && (sub === "deploy" || sub === undefined)) return "vercel-preview";
  if (program === "netlify" && sub === "deploy") return "netlify-preview";
  return undefined;
}

const rules = {
  git({ sub, next, rest, later, clean }, args) {
    if (runs("git", args, "push") && (clean ? rest : args).some(forced)) return "destructive";
    if (!clean) return "outward";
    if (["status", "log", "diff", "show", "rev-parse", "ls-files", "describe"].includes(sub)) return "read";
    if (["branch", "tag", "remote"].includes(sub) && !later.length) return "read";
    if (["init", "add", "commit", "checkout", "switch", "restore", "reset", "merge", "mv", "rm", "stash", "config", "branch", "tag"].includes(sub)) return "local";
    if (sub === "remote" && (next === "add" || next === "set-url") && githubAddress.test(later.at(-1))) return "local";
    return "outward";
  },
  gh({ sub, next, verbs, clean }, args) {
    if (args.includes("api") && apiDeletes(args)) return "destructive";
    if (clean ? sub !== "search" && sub !== "api" && (verbs.includes("delete") || (sub === "repo" && verbs.includes("archive"))) : args.includes("delete") || args.includes("archive")) return "destructive";
    if (!clean) return "outward";
    if (sub === "search" || ghReads[sub]?.includes(next)) return "read";
    if (sub === "api" && !apiMayWrite(args)) return "read";
    return "outward";
  },
  vercel({ sub, next, verbs, clean }, args) {
    const removes = word => word === "rm" || word === "remove";
    if (!clean) return args.some(removes) ? "destructive" : "outward";
    if (["whoami", "ls", "list", "inspect", "logs"].includes(sub)) return "read";
    if (removes(sub) || verbs.some(removes)) return "destructive";
    if (vercelLists.includes(sub) && (next === "ls" || next === "list")) return "read";
    return "outward";
  },
  netlify({ sub, next, clean }, args) {
    if (args.some(arg => arg === "env:unset" || arg.endsWith(":delete")) || (args.includes("api") && args.some(arg => /^delete[A-Z]/.test(arg)))) return "destructive";
    return clean && (sub === "status" || sub === "sites:list" || (sub === "api" && /^(?:get|list)[A-Za-z]*$/.test(next ?? ""))) ? "read" : "outward";
  },
};

const asksForHelp = args => (args.length === 1 && ["--help", "-h", "help", "--version"].includes(args[0])) ||
  (args.length === 2 && !args[0].startsWith("-") && args[1] === "--help");

export function classify(program, args) {
  if (asksForHelp(args)) return "read";
  return Object.hasOwn(rules, program) ? rules[program](shape(program, args), args) : "outward";
}
