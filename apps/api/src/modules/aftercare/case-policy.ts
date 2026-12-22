import { exists } from "../../db/subquery";
import { at, liveTerm } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { customer } from "../commercial/policy";
import { placeCapability } from "../places/policy";

export const configuredSteward = "(SELECT account_id FROM case_steward_config)";

export function withCaseSteward(access: SessionAccess, accountId: string | undefined): SessionAccess {
  return { sql: `${access.sql}, case_steward_config(account_id) AS (VALUES (?))`, params: [...access.params, accountId ?? null] };
}

export const stewardGrant = (account: string) => `EXISTS (SELECT 1 FROM steward_grants g
  WHERE g.account_id = ${account} AND g.revoked_at IS NULL AND g.granted_at <= ${at})`;

export const mayReport = (s: string) => `(${customer(s)} AND (${s}.account_id IN (j.owner_id, j.requester_id)
  OR ${placeCapability("j.place_id", `${s}.account_id`, "book")} OR ${placeCapability("j.place_id", `${s}.account_id`, "approve")}) )`;
// Without a live configured steward nobody would own the case, and a steward cannot own their own report.
export const stewardAccepts = (s: string) => exists(`SELECT 1 FROM accounts steward JOIN account_contexts c ON c.account_id = steward.id AND c.role = 'customer'
  WHERE steward.id = ${configuredSteward} AND steward.id <> ${s}.account_id AND steward.state = 'active' AND steward.verified_at <= ${at}
    AND ${stewardGrant("steward.id")}`);

export const caseSteward = (s: string) => `(${s}.role = 'customer' AND pc.case_owner_id = ${s}.account_id
  AND pc.case_owner_id = ${configuredSteward} AND ${stewardGrant(`${s}.account_id`)})`;

export const caseProviderGrant = (s: string) => `(${s}.role IN ('provider_admin', 'foreman') AND ${s}.business_id = j.business_id
  AND ${s}.membership_id IS NOT NULL AND EXISTS (SELECT 1 FROM case_grants g WHERE g.case_id = pc.id
    AND g.context_id = ${s}.context_id AND g.capability = pc.provider_audience AND ${liveTerm("g")}))`;

export const casePacket = (p: string) => `${p}.case_id = pc.id AND ${p}.kind = 'provider_packet'
  AND ${p}.audience = pc.provider_audience AND ${p}.at <= ${at}`;

export const casePacketExists = `EXISTS (SELECT 1 FROM case_events packet WHERE ${casePacket("packet")})`;
