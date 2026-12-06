// D1 rejects a statement once the expression depth summed over its nested
// scopes exceeds 100. A FROM clause ends that sum, so a subquery composed into
// a deep predicate is embedded through one. `select` is a complete SELECT; its
// outer references resolve as before, and no alias is introduced.
export const exists = (select: string) => `EXISTS (SELECT 1 FROM (${select}))`;
