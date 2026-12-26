import type { MarketContact, MarketListing, MarketQuery } from "@plannearby/api-contract";
import { useCallback, useEffect, useState } from "react";
import { Feed, ListingCard } from "../../market/feed";
import { Button, Dialog, Glyph, LoadingState, StatusBanner, TextField } from "../../ui";
import { useSession } from "../session";
import { RemoveDialog } from "./commands";
import { emailLink, prepareContactReveal, type MarketNotice, type MemberView } from "./model";

type Selection = { action: "contact" | "remove"; listing: MarketListing; drop: (id: string) => void };
type Drop = (id: string, notice: "removed" | "unavailable") => void;

type ListingProps = {
  view: Pick<MemberView, "t" | "dates" | "countries">;
  listing: MarketListing;
  market?: MarketQuery["market"];
  onSelect: (action: Selection["action"]) => void;
};

export function MemberListingCard({ view, listing, market, onSelect }: ListingProps) {
  const { t } = view;
  return <ListingCard view={view} listing={listing} name={listing.displayName} hidden={!listing.visible} market={market}>
    {titleId => <>
      {listing.visible && <Button variant="secondary" aria-describedby={titleId} onClick={() => onSelect("contact")}>
        <Glyph name="message" />{t("shared.market.contact")}
      </Button>}
      {listing.canRemove && <Button variant="text" aria-describedby={titleId} onClick={() => onSelect("remove")}>
        {t("shared.market.remove")}
      </Button>}
    </>}
  </ListingCard>;
}

type ContactProps = {
  view: MemberView;
  listing: MarketListing;
  onClose: () => void;
  drop: Drop;
};

function ContactDialog({ view, listing, onClose, drop }: ContactProps) {
  const { t, client, context } = view;
  const { markUnauthenticated } = useSession();
  const [reveal] = useState(() => prepareContactReveal(client, listing.id, context.contextId));
  const [contact, setContact] = useState<MarketContact | "loading" | "limited" | "failed">("loading");
  useEffect(() => {
    if (contact !== "loading") return;
    const controller = new AbortController();
    void reveal(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) setContact(result.data);
      else if (result.error.code === "NOT_FOUND") drop(listing.id, "unavailable");
      else if (result.error.code === "UNAUTHENTICATED" && !result.error.current) markUnauthenticated();
      else if (result.error.code === "RATE_LIMITED" || (result.error.code === "INVALID_RESPONSE" && result.error.status === 429)) setContact("limited");
      else setContact("failed");
    });
    return () => controller.abort();
  }, [contact, reveal, listing.id, drop, markUnauthenticated]);
  return <Dialog open title={t("shared.market.contact")} closeLabel={t("shared.action.close")}
    onOpenChange={open => { if (!open) onClose(); }}>
    <div className="space-y-4">
      <p><bdi>{listing.displayName}</bdi> · <bdi>{listing.service}</bdi></p>
      {typeof contact === "object" ? <>
        <TextField readOnly value={contact.replyEmail} label={t("shared.market.replyEmail")} dir="ltr" autoComplete="off"
          onFocus={event => event.currentTarget.select()} hint={t("shared.market.emailFallback")} />
        <a className="bb-button bb-button--primary" href={emailLink(contact.replyEmail)}>{t("shared.market.sendEmail")}</a>
      </> : contact === "limited" ? <StatusBanner title={t("shared.market.contactLimited")} tone="attention" announce="assertive" />
      : contact === "failed" ? <StatusBanner title={t("shared.market.contactError")} tone="critical" announce="assertive" action={
        <Button variant="secondary" onClick={() => setContact("loading")}>{t("shared.action.retry")}</Button>
      } /> : <LoadingState label={t("shared.market.loading")} />}
    </div>
  </Dialog>;
}

type FeedProps = {
  view: MemberView;
  query: MarketQuery;
  onNotice: (notice: MarketNotice) => void;
};

export function MemberFeed({ view, query, onNotice }: FeedProps) {
  const { markUnauthenticated } = useSession();
  const [selection, setSelection] = useState<Selection>();

  const drop: Drop = useCallback((id, notice) => {
    setSelection(undefined);
    selection?.drop(id);
    onNotice(notice);
  }, [onNotice, selection]);
  return <>
    <Feed view={view} query={query} load={view.client.listMarketListings} onUnauthenticated={markUnauthenticated}>
      {(listing, drop) => <MemberListingCard view={view} listing={listing} market={query.market} onSelect={action => setSelection({ action, listing, drop })} />}
    </Feed>
    {selection?.action === "contact" && <ContactDialog key={selection.listing.id} view={view} listing={selection.listing} onClose={() => setSelection(undefined)} drop={drop} />}
    {selection?.action === "remove" && <RemoveDialog view={view} listing={selection.listing} onClose={() => setSelection(undefined)}
      onRemoved={() => drop(selection.listing.id, "removed")} onUnavailable={() => drop(selection.listing.id, "unavailable")} />}
  </>;
}
