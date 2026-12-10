import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const markdown = value => value.replace(/[\\`*_[\]<>]/g, "\\$&");
const pageSize = 200;
const header = "# Durable memory\n\n";
function* exportBlocks(store) {
  yield header;
  let after = 0;
  for (;;) {
    const page = store.exportRows(after, pageSize);
    if (!page.length) break;
    yield page.map(({ fact, kind, status, observedAt }) =>
      `- ${new Date(observedAt).toISOString().slice(0, 10)} (${kind}, ${status}) ${markdown(fact)}\n`).join("");
    after = page.at(-1).id;
    if (page.length < pageSize) break;
  }
}

export function createDurableExport({ dir, store, log = () => {} }) {
  const path = join(dir, "durable-memory.md");
  const temporary = `${path}.${process.pid}.tmp`;
  let tail = Promise.resolve();
  let exported = -1;

  function queue(work) {
    const pending = tail.then(work);
    tail = pending.catch(() => log("Durable memory export could not be refreshed."));
    return pending;
  }

  async function write(revision) {
    await mkdir(dir, { mode: 0o700, recursive: true });
    await rm(temporary, { force: true });
    const file = await open(temporary, "wx", 0o600);
    try {
      try {
        await chmod(temporary, 0o600);
        for (const block of exportBlocks(store)) await file.writeFile(block);
      } finally {
        await file.close();
      }
      if (revision === store.revision()) {
        await rename(temporary, path);
        exported = revision;
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }

  return {
    verify() {
      return queue(async () => {
        const revision = store.revision();
        const expected = createHash("sha256");
        for (const block of exportBlocks(store)) expected.update(block);
        const found = createHash("sha256");
        const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const before = await file.stat({ bigint: true });
          if (!before.isFile()) return false;
          for await (const chunk of file.createReadStream({ autoClose: false })) found.update(chunk);
          const after = await lstat(path, { bigint: true });
          return after.isFile() && before.ino === after.ino && before.dev === after.dev &&
            before.ctimeNs === after.ctimeNs && revision === store.revision() && expected.digest("hex") === found.digest("hex");
        } finally {
          await file.close();
        }
      });
    },
    refresh({ forget = false } = {}) {
      return queue(async () => {
        if (forget) {
          await rm(path, { force: true });
          exported = -1;
        }
        const revision = store.revision();
        if (revision !== exported) await write(revision);
      });
    },
    discard() {
      return queue(async () => {
        await rm(path, { force: true });
        exported = -1;
      });
    },
    settled: () => tail,
  };
}
