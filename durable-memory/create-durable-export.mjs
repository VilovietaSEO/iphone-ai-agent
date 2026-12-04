import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const markdown = value => value.replace(/[\\`*_[\]<>]/g, "\\$&");
const pageSize = 200;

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
        await file.writeFile("# Durable memory\n\n");
        let after = 0;
        for (;;) {
          const page = store.exportRows(after, pageSize);
          if (!page.length) break;
          const block = page.map(({ fact, kind, status, observedAt }) =>
            `- ${new Date(observedAt).toISOString().slice(0, 10)} (${kind}, ${status}) ${markdown(fact)}\n`).join("");
          await file.writeFile(block);
          after = page.at(-1).id;
          if (page.length < pageSize) break;
        }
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
