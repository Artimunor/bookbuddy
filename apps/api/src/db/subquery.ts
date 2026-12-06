// D1 rejects a statement once the expression depth summed over its nested
// scopes exceeds 100. A FROM clause ends that sum, so a subquery composed into
// a deep predicate is embedded through one. `select` is a complete SELECT; its
// outer references resolve as before, and no alias is introduced.
export const exists = (select: string) => `EXISTS (SELECT 1 FROM (${select}))`;
// `select` must yield one column and at most one row by construction (LIMIT 1,
// an aggregate without GROUP BY, or a unique-key lookup): with several rows the
// row a scalar subquery takes is unspecified, and the two forms could differ.
// Not for `IN (...)` or row values. A JSON result loses its subtype when SQLite
// cannot merge `select` into the wrapper, so consume it through `json()`.
export const scalar = (select: string) => `(SELECT * FROM (${select}))`;
