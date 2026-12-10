export const packetSnapshotCount = 14;
export const packetSnapshotName = slot => `snapshot-${String(slot).padStart(2, "0")}`;
export const packetSnapshotNames = Object.freeze(Array.from({ length: packetSnapshotCount }, (_, slot) => packetSnapshotName(slot)));
