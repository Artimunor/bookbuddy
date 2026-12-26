import { marketLimits, type MarketDraft, type MarketKind, type MarketListing } from "@plannearby/api-contract";
import { useId, useState } from "react";
import { LocationFields } from "../../market/location";
import type { Place } from "../../market/model";
import { Button, Dialog, SegmentedControl, TextField } from "../../ui";
import type { T } from "../now/common";
import { useSession } from "../session";
import { usePendingOperation, type PendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { publicationDraft, teamName, type MemberView } from "./model";

type CommandActionProps = {
  t: T;
  command: Pick<PendingOperation<unknown>, "pending" | "state" | "check">;
  remove?: boolean;
};

function CommandAction({ t, command, remove }: CommandActionProps) {
  const sending = command.state === "sending";
  return <div className="space-y-3">
    {command.state === "failed" && <p role="alert" className="text-critical-ink">
      {remove ? t("shared.market.removeError") : t("shared.market.publishError")}
    </p>}
    <PendingReceiptNotice state={command.state} />
    {command.pending && !sending ? <>
      <p role="status">{t("web.portal.closeout.checking")}</p>
      <Button onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>
    </> : <Button type="submit" variant={remove ? "destructive" : "primary"} pending={sending} disabled={sending}>
      {remove ? t("shared.market.remove") : t("shared.market.publish")}
    </Button>}
  </div>;
}

type Audience = "public" | "members";
type PublishProps = {
  view: MemberView;
  initialKind: "work" | "individual";
  onClose: () => void;
  onPublished: () => void;
};

export function PublishDialog({ view, initialKind, onClose, onPublished }: PublishProps) {
  const { t, client, context } = view;
  const { account } = useSession();
  const team = teamName(context);
  const [kind, setKind] = useState<MarketKind>(initialKind);
  const [audience, setAudience] = useState<Audience>("public");
  const consentId = useId();
  const [place, setPlace] = useState<Place>({ countryCode: "" });
  const [invalid, setInvalid] = useState<string>();
  const command = usePendingOperation("market-publish",
    (body: { operationId: string; payload: MarketDraft }) => client.publishMarketListing(body),
    onPublished, undefined, { onCommitted: onPublished });
  const locked = command.state === "sending" || !!command.pending;

  function publish(form: HTMLFormElement) {
    if (locked) return;
    const result = publicationDraft(new FormData(form), kind, context, place, account?.email);
    if (!result.draft) {
      setInvalid(result.field);
      const field = form.elements.namedItem(result.field);
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    setInvalid(undefined);
    command.start({ operationId: crypto.randomUUID(), payload: result.draft });
  }

  return <Dialog open title={t("shared.market.post")} closeLabel={t("shared.action.close")}
    onOpenChange={open => { if (!open && command.state !== "sending") onClose(); }}>
    <form className="space-y-4" autoComplete="off" onChange={() => { if (invalid) setInvalid(undefined); }}
      onSubmit={event => { event.preventDefault(); publish(event.currentTarget); }}>
      <fieldset className="min-w-0 space-y-4" disabled={locked} hidden={!!command.pending && command.state !== "sending"}>
        <SegmentedControl<MarketKind> label={t("shared.market.adType")} value={kind} onValueChange={setKind} options={[
          { value: "work", label: t("shared.market.need") },
          { value: "individual", label: t("shared.market.offer") },
          ...(team ? [{ value: "team" as const, label: t("shared.market.teamOffer") }] : []),
        ]} />
        {kind === "team" ? <div>
          <p className="text-label">{t("shared.market.teamName")}</p><p><bdi>{team}</bdi></p>
        </div> : <TextField name="displayName" label={t("shared.market.displayName")} required maxLength={marketLimits.displayName} />}
        <TextField name="service" label={t("shared.market.service")} hint={t("shared.market.examples")} required maxLength={marketLimits.service}
          aria-describedby={audience === "public" ? consentId : undefined} error={invalid === "service" ? t("shared.market.invalidDraft") : undefined} />
        <label className="bb-field">
          <span className="text-label">{t("shared.market.description")}</span>
          <textarea className="bb-input" rows={4} dir="auto" name="description" required maxLength={marketLimits.description}
            aria-invalid={invalid === "description" || undefined} aria-describedby={audience === "public" ? consentId : undefined} />
          {invalid === "description" && <span role="alert" className="text-supporting text-critical-ink">{t("shared.market.invalidDraft")}</span>}
        </label>
        <LocationFields area="city" view={view} place={place} invalid={invalid}
          onChange={next => { setPlace(next); setInvalid(undefined); }} />
        <TextField type="email" name="replyEmail" label={t("shared.market.replyEmail")} dir="ltr" autoComplete="off"
          required maxLength={marketLimits.replyEmail} />
        <SegmentedControl<Audience> name="audience" label={t("shared.market.audience")} value={audience} onValueChange={setAudience} options={[
          { value: "public", label: t("shared.market.public") },
          { value: "members", label: t("shared.market.membersOnly") },
        ]} />
        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-supporting">
          <input key={`${kind}:${audience}`} type="checkbox" required name="consent" value={audience} className="size-5 shrink-0" />
          <span id={consentId}>{audience === "public" ? t("shared.market.publicConsent") : t("shared.market.consent")}</span>
        </label>
      </fieldset>
      {invalid && invalid !== "service" && invalid !== "description" && <p role="alert" className="text-critical-ink">{t("shared.market.invalidDraft")}</p>}
      <CommandAction t={t} command={command} />
    </form>
  </Dialog>;
}

type RemoveProps = {
  view: MemberView;
  listing: MarketListing;
  onClose: () => void;
  onRemoved: () => void;
  onUnavailable: () => void;
};

export function RemoveDialog({ view, listing, onClose, onRemoved, onUnavailable }: RemoveProps) {
  const { t, client, context } = view;
  const command = usePendingOperation(`market-remove:${listing.id}`,
    ({ operationId }: { operationId: string }) => client.removeMarketListing(listing.id, {
      operationId, payload: { expectedContextId: context.contextId },
    }), onRemoved, code => { if (code === "NOT_FOUND") onUnavailable(); }, { onCommitted: onRemoved });
  return <Dialog open title={t("shared.market.removeConfirm")} closeLabel={t("shared.action.cancel")}
    onOpenChange={open => { if (!open && command.state !== "sending") onClose(); }}>
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      if (!command.pending) command.start({ operationId: crypto.randomUUID() });
    }}>
      <p><bdi>{listing.service}</bdi> · <bdi>{listing.displayName}</bdi> · <bdi>{listing.location.cityName}</bdi></p>
      <CommandAction t={t} command={command} remove />
    </form>
  </Dialog>;
}
