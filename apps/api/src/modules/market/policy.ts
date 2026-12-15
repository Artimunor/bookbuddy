import { marketPlaceSearchKey } from "@plannearby/domain";
import { accessClock, at } from "../access/policy";
import type { SessionAccess } from "../auth/session";

export function marketAccess(session: SessionAccess, now: number, publishAs?: string): SessionAccess {
  const access = accessClock(session, now);
  return { params: publishAs === undefined ? access.params : [...access.params, publishAs], sql: `${access.sql}, market_member AS MATERIALIZED (
    SELECT s.* FROM live_scope s JOIN accounts a ON a.id = s.account_id
    WHERE a.setup_at IS NOT NULL${publishAs === undefined ? "" : " AND a.email_normalized = ?"}
  )` };
}

export const memberScope = { sql: "SELECT * FROM market_member" };

export const publicationJoins = `JOIN accounts author ON author.id = l.author_id
  LEFT JOIN membership_roles team ON team.id = l.team_grant_id
  LEFT JOIN businesses business ON business.id = team.business_id`;

// A regrant can reuse the context, but it does not renew publication consent.
export const visible = `(author.state = 'active' AND author.setup_at IS NOT NULL AND (
  l.kind <> 'team' OR (
    team.account_id = l.author_id AND team.role = 'provider_admin' AND team.revoked_at IS NULL
    AND team.granted_at <= ${at} AND business.state = 'approved'
    AND EXISTS (SELECT 1 FROM memberships m WHERE m.id = team.membership_id AND m.state = 'active')
    AND EXISTS (SELECT 1 FROM account_contexts c WHERE c.role_grant_id = team.id)
  )
))`;

export const canRemove = `(l.author_id = scope.account_id OR l.team_grant_id IN (
  SELECT g.id FROM market_member admin JOIN memberships m ON m.business_id = admin.business_id
  JOIN membership_roles g ON g.membership_id = m.id AND g.role = 'provider_admin'
  WHERE admin.role = 'provider_admin'
))`;

export function foldSearch(text: string): string {
  const normalized = text.normalize("NFKC");
  // A marks-only query must not become an empty substring that matches every ad.
  return (marketPlaceSearchKey(normalized) || normalized).toUpperCase().replace(/\s+/gu, " ");
}
