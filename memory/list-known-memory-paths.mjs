const snapshotSlots = 14;

export function listKnownMemoryPaths({ packetNames, statePath, ownerContextPath, taskListPath }) {
  return [
    ...packetNames.map(name => `executive-text/standing/${name}`),
    ...Array.from({ length: snapshotSlots }, (_, slot) => `executive-text/standing/snapshot-${String(slot).padStart(2, "0")}`),
    statePath,
    ownerContextPath,
    taskListPath,
  ];
}
