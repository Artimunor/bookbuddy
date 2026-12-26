import { createPlacesClient } from "@plannearby/api-client";
import type { PlaceDetails } from "@plannearby/api-contract";
import type { GeoCoords } from "@plannearby/domain";
import { useMemo, useState } from "react";
import { Button, MapPicker, StatusBanner } from "../../ui";
import { usePortal } from "../now/common";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { knownArea } from "./area";
import "./styles.css";

type PinOperation = { operationId: string; expectedRevision: number; pin: GeoCoords };

// The one pin step for a place, shared by the place page and request step 2. Confirming activates the place.
export function PlacePinStep({ place, onPlace, onClose }: { place: PlaceDetails; onPlace: (place: PlaceDetails) => void; onClose?: () => void }) {
  const { t, api, locale, preferences } = usePortal();
  const places = useMemo(() => createPlacesClient(api), [api]);
  const startView = useMemo(() => knownArea(place.address, locale, preferences?.displayZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone),
    [place.address, locale, preferences?.displayZone]);
  const [pin, setPin] = useState<GeoCoords | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  async function refresh() {
    setRefreshFailed(false);
    const result = await places.getPlace(place.id);
    if (result.ok) onPlace(result.data);
    else setRefreshFailed(true);
  }
  const command = usePendingOperation(
    `place-pin:${place.id}`,
    (input: PinOperation) => places.setPlacePin(place.id, { operationId: input.operationId, expectedRevision: input.expectedRevision, payload: { pin: input.pin } }),
    onPlace,
    code => { if (code === "STALE_REVISION") void refresh(); },
    { onCommitted: () => void refresh() },
  );
  const busy = command.state === "sending";
  const checking = command.state === "checking";
  return <div className="space-y-3">
    <MapPicker value={pin} initialCenter={place.pin} startView={startView} address={place.address} onChange={setPin} disabled={busy || checking} labels={{
      title: t("web.portal.map.pinTitle"),
      hint: t("web.portal.map.pinHint"),
      zoomIn: t("web.portal.map.zoomIn"),
      zoomOut: t("web.portal.map.zoomOut"),
      dropHere: t("web.portal.map.dropHere"),
      attribution: t("web.portal.map.attribution"),
      keys: t("web.portal.map.pinKeys"),
      notLoaded: t("web.portal.map.notLoaded"),
      retry: t("web.portal.work.retry"),
    }} actions={<>
      {pin && <Button disabled={checking} pending={busy} onClick={() =>
        command.start({ operationId: crypto.randomUUID(), expectedRevision: place.revision, pin })}>{t("web.portal.map.confirmPin")}</Button>}
      {onClose && <Button variant="text" disabled={busy || checking} onClick={onClose}>{t("web.portal.work.close")}</Button>}
    </>} />
    {(command.state === "failed" || refreshFailed) && <StatusBanner tone="critical" announce="assertive" title={refreshFailed ? t("web.portal.work.failed") : t("web.portal.auth.notSaved")} />}
    <PendingReceiptNotice state={command.state} />
    {checking && <StatusBanner tone="attention" announce="polite" title={t("web.portal.auth.uncertain")}
      action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
  </div>;
}
