export const normalizeFact = value => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
