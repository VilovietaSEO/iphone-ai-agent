import { readdir } from "node:fs/promises";

export const githubRepositoryPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;

function githubOrigin(value) {
  const url = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/?$/i.exec(value.trim());
  const ssh = /^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+)$/i.exec(value.trim());
  return (url?.[1] ?? ssh?.[1])?.replace(/\.git$/i, "").toLowerCase();
}

export async function syncGitHubProject({ directory, repository, operation, git, download }) {
  const address = `https://github.com/${repository}.git`;
  try {
    if (operation === "clone") {
      if ((await readdir(directory)).length) return { error: "Clone into an empty project folder." };
      await download(["clone", "--no-recurse-submodules", "--", address, "."]);
    } else {
      const prefix = (await git(["rev-parse", "--show-prefix"])).trim();
      if (prefix) return { error: "Choose the repository's root folder for GitHub sync." };
      const origin = await git(["config", "--local", "--get", "remote.origin.url"]);
      if (githubOrigin(origin) !== repository.toLowerCase()) {
        return { error: "That repository does not match this project's GitHub origin." };
      }
      let upstream;
      if (operation === "fast-forward") {
        if ((await git(["status", "--porcelain=v1"])).trim()) {
          return { error: "Clean or commit your working changes before fast-forwarding. You can fetch without changing them." };
        }
        const branch = (await git(["symbolic-ref", "--short", "HEAD"])).trim();
        if (!branch || branch.startsWith("-")) return { error: "Check out a branch before fast-forwarding." };
        const readBranchSetting = key => git(["config", "--local", "--get", `branch.${branch}.${key}`]).then(value => value.trim()).catch(() => "");
        const [remote, merge] = await Promise.all([readBranchSetting("remote"), readBranchSetting("merge")]);
        if (remote !== "origin" || !merge.startsWith("refs/heads/")) {
          return { error: "This branch needs a GitHub origin upstream before it can be fast-forwarded." };
        }
        await git(["check-ref-format", merge]);
        upstream = merge.replace(/^refs\/heads\//, "refs/remotes/origin/");
      }
      await download(["fetch", "--prune", "--no-recurse-submodules", "--", address, "+refs/heads/*:refs/remotes/origin/*"]);
      if (upstream) await git(["merge", "--ff-only", upstream]);
    }
    const commit = (await git(["rev-parse", "HEAD"])).trim();
    return { repository, operation, commit };
  } catch {
    return { error: operation === "fast-forward"
      ? "Git did not finish the fast-forward. Check GitHub access and whether the branch can advance cleanly."
      : "GitHub did not return the repository. Check the repository name and the GitHub connection." };
  }
}
