export const consistencyKind = "summary_consistency";
export const consistencyVerdict = Object.freeze({ consistent: "consistent", contradicts: "contradicts" });

export async function summaryContradicts({ judge, ongoing, markdown }) {
  if (!judge || !ongoing) return false;
  const verdict = await Promise.resolve(judge(consistencyKind, `The work the system tracks, which is right:\n${ongoing}\n\nThe new summary of older conversation:\n${markdown}`)).catch(() => null);
  return verdict === consistencyVerdict.contradicts;
}
