import { isAbsolute, normalize } from "node:path";

const systemRoots = ["/System/Library", "/usr/lib", "/private/var/db/timezone"];
const systemFiles = ["/dev/null", "/dev/urandom", "/dev/random"];

function pathLiteral(path) {
  if (typeof path !== "string" || !isAbsolute(path) || normalize(path) !== path || path === "/" ||
      /[\u0000-\u001f\u007f"\\]/u.test(path)) throw new TypeError("Invalid sandbox policy path.");
  return JSON.stringify(path);
}

const rules = (filter, paths) => [...new Set(paths)].map(path => `(${filter} ${pathLiteral(path)})`).join(" ");

export function createLocalProfile({ executable, stage, scratch, libraries = [], runtimeRoots = [], libraryDirs = [] }) {
  const readRoots = [...systemRoots, stage, scratch, ...runtimeRoots];
  const readFiles = [...systemFiles, executable, ...libraries];
  const ancestors = [...new Set([...readRoots, ...readFiles])].map(pathLiteral).join(" ");
  return [
    "(version 1)",
    "(deny default)",
    '(import "dyld-support.sb")',
    `(allow process-exec (literal ${pathLiteral(executable)}))`,
    '(allow sysctl-read (sysctl-name "hw.pagesize_compat" "hw.machine" "hw.memsize" "kern.ostype" "kern.hostname" "kern.osrelease" "kern.version" "kern.osproductversion"))',
    `(allow file-read-metadata (apply path-ancestors (list ${ancestors})) ${rules("subpath", libraryDirs)})`,
    `(allow file-read* ${rules("subpath", readRoots)} ${rules("literal", readFiles)})`,
    `(allow file-map-executable ${rules("subpath", [...systemRoots, ...runtimeRoots])} ${rules("literal", [executable, ...libraries])})`,
    `(allow file-write* (subpath ${pathLiteral(scratch)}) (literal "/dev/null"))`,
    "(deny file-write-flags)",
    "(deny file-write-owner)",
    "(deny process-info*)",
    "(allow process-info* (target self))",
    '(deny sysctl-read (sysctl-name "kern.procargs" "kern.procargs2"))',
    "(deny process-fork)",
    "(deny signal)",
    "(allow signal (target self))",
    "(deny network*)",
    "(deny mach-lookup)",
    "(deny mach-register)",
    "(deny appleevent-send)",
    "",
  ].join("\n");
}
