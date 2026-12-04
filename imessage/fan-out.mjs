export async function fanOut(items, work, { atOnce = 16, tries = 3, pause = 400, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const results = new Array(items.length);
  let next = 0;
  const runner = async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      for (let attempt = 1; ; attempt += 1) {
        try {
          results[index] = { value: await work(items[index], index, attempt), attempts: attempt };
          break;
        } catch (error) {
          if (attempt >= tries) {
            results[index] = { error, attempts: attempt };
            break;
          }
          await wait(pause * 2 ** (attempt - 1));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(atOnce, items.length)) }, runner));
  return results;
}
