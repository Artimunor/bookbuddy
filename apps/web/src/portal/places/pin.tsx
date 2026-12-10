import { createPlacesClient } from "@plannearby/api-client";
import type { PlaceDetails } from "@plannearby/api-contract";
import type { GeoCoords } from "@plannearby/domain";
import { useMemo, useState } from "react";
import { Button, MapPicker } from "../../ui";
import { usePortal } from "../now/common";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";

type PinOperation = { operationId: string; expectedRevision: number; pin: GeoCoords };

// The one pin step for a place, shared by the place page and request step 2. Confirming activates the place.
export function PlacePinStep({ place, onPlace }: { place: PlaceDetails; onPlace: (place: PlaceDetails) => void }) {
  const { t, api } = usePortal();
  const places = useMemo(() => createPlacesClient(api), [api]);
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
    <MapPicker value={pin} initialCenter={place.pin} onChange={setPin} disabled={busy || checking} labels={{
      title: t("web.portal.map.pinTitle"),
      hint: t("web.portal.map.pinHint"),
      zoomIn: t("web.portal.map.zoomIn"),
      zoomOut: t("web.portal.map.zoomOut"),
      dropHere: t("web.portal.map.dropHere"),
      attribution: t("web.portal.map.attribution"),
    }} />
    {(command.state === "failed" || refreshFailed) && <p role="alert">{t("web.portal.work.failed")}</p>}
    <PendingReceiptNotice state={command.state} />
    {checking && <><p role="status">{t("web.portal.auth.uncertain")}</p><Button onClick={command.check}>{t("web.portal.work.checkAgain")}</Button></>}
    <Button disabled={!pin || checking} pending={busy} onClick={() => {
      if (pin) command.start({ operationId: crypto.randomUUID(), expectedRevision: place.revision, pin });
    }}>{t("web.portal.map.confirmPin")}</Button>
  </div>;
}
