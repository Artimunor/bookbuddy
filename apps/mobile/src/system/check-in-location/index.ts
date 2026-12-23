import { useEffect, useState } from "react";
import { localPreferenceStorage } from "../../i18n/storage";
import type { ScopedRepository } from "../../repository/repository";
import { createAccountChoice } from "../account-choice";
import { addPoint } from "./point";
import { source } from "./source";

const choice = createAccountChoice("plannearby-save-location-v1", localPreferenceStorage);

export type PointChoice = { on: boolean; asking: boolean; refused: boolean; change: (on: boolean) => void };

/** Whether this account saves its location with a check-in or check-out. Null where the device cannot offer it. */
export function usePointChoice(accountId: string | undefined): PointChoice | null {
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!source || !accountId) return;
    let live = true;
    // Nobody is asked for access at the moment they check in, so a lapsed permission leaves the switch off.
    void Promise.all([choice.read(accountId), source.granted()])
      .then(([last, granted]) => { if (live && last && granted) setOn(true); }, () => undefined);
    return () => { live = false; };
  }, [accountId]);
  if (!source || !accountId) return null;
  const { request } = source;
  async function change(next: boolean) {
    setRefused(false);
    if (next) {
      setAsking(true);
      const granted = await request().catch(() => false);
      setAsking(false);
      setRefused(!granted);
      if (!granted) return;
    }
    setOn(next);
    if (accountId) await choice.write(accountId, next).catch(() => undefined);
  }
  return { on, asking, refused, change: (next) => { void change(next); } };
}

export async function addLocation(repository: ScopedRepository, operationId: string, tappedAt: number): Promise<boolean> {
  return source !== null && addPoint(source, repository, { operationId, tappedAt });
}
