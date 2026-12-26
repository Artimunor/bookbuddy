import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createWebTranslator } from "@plannearby/i18n/web";
import { BrowserRouter, useLocation } from "react-router";
import {
  ActionLink, Badge, Button, Card, ChoiceGroup, CodeField, CrewDots, Dialog, Dock, EmptyState, ErrorState, FactList, JobLine,
  LiveArrivalMap, LiveCapsule, LoadingState, NeedsYouCard, Page, PortalShell, QuoteTable, Row, RowList, Section, SegmentedControl, Sheet, Stamp,
  StarRating, StatusBanner, SwitchRow, TextField, TwinBubble, TwinCard, TwoClock, type Clock, type JobLineProps, type PortalShellProps,
} from "..";
import { liveMapCopy } from "../../portal/live/copy";
import "../../entry/styles.css";
import "./showcase.css";

const navigation: PortalShellProps["nav"] = {
  now: { label: "Now", to: "#now" },
  bookings: { label: "Bookings", to: "#bookings" },
  market: { label: "Marketplace", to: "/portal/market" },
  messages: { label: "Messages", to: "#messages", unread: { value: "1", label: "1 unread" } },
  places: { label: "Places", to: "#places" },
  settings: { label: "Settings", to: "#settings" },
  help: { label: "Help", to: "/portal/help" },
};

const day: JobLineProps = {
  stages: [
    { id: "ready", label: "Confirmed" }, { id: "travel", label: "On the way" }, { id: "arrived", label: "On site" },
    { id: "work", label: "Working" }, { id: "done", label: "Finished" },
  ],
  currentId: "travel", ariaLabel: "Step 2 of 5, On the way; arrival is an estimate.",
  fractionToNext: 0.4, estimateLabel: "Progress toward the shared arrival estimate",
};

const journey: JobLineProps = {
  stages: [
    { id: "request", label: "Requested" }, { id: "quote", label: "Quoted" }, { id: "booked", label: "Booked" },
    { id: "visit", label: "Visit" }, { id: "sign-off", label: "Signed off" }, { id: "paid", label: "Paid" },
  ],
  currentId: "booked", ariaLabel: "Step 3 of 6, Booked", quiet: true,
};

const clocks: Clock = { main: { value: "09:10–09:20", zoneLabel: "Spain time" }, own: { value: "08:10–08:20", zoneLabel: "your time" } };
const visitClock: Clock = { main: { value: "Tue 24 Nov, 09:00–10:00", zoneLabel: "Spain time" }, own: { value: "08:00–09:00", zoneLabel: "your time" } };
const crew = [
  { id: "mateo", initials: "MR", name: "Mateo Ruiz", role: "Foreman", tone: "a" },
  { id: "diego", initials: "DT", name: "Diego Torres", role: "Installer", tone: "b" },
] as const;

function Specimen({ id, title, label, children }: { id: string; title: string; label: string; children: ReactNode }) {
  return <section className="gallery-section" id={id} aria-labelledby={`${id}-title`}>
    <div><p className="gallery-kicker">{label}</p><h2 id={`${id}-title`} className="text-page-title">{title}</h2></div>
    {children}
  </section>;
}

function Gallery() {
  const { hash } = useLocation();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [field, setField] = useState(false);
  const [rtl, setRtl] = useState(false);
  const [overlay, setOverlay] = useState<"dialog" | "sheet" | null>(null);
  const [feedback, setFeedback] = useState(false);
  const [shareLocation, setShareLocation] = useState(true);
  const [tab, setTab] = useState<"active" | "past">("active");
  const [stars, setStars] = useState(3);
  const [visitTime, setVisitTime] = useState<"morning" | "evening" | null>("morning");
  const [topic, setTopic] = useState<"quality" | "damage" | "timing" | null>(null);

  const mapNow = Date.UTC(2026, 10, 24, 7, 58);
  const mapArrival = { startsAt: Date.UTC(2026, 10, 24, 8, 10), endsAt: Date.UTC(2026, 10, 24, 8, 20) };
  const sampleMap = {
    destination: { latitude: 38.7895, longitude: 0.1661, label: "Villa Mar" },
    travelers: [
      {
        id: "crew:visit-1",
        role: "crew" as const,
        label: "Reformas Ruiz",
        initials: "MR",
        latitude: 38.7812,
        longitude: 0.1785,
        heading: 312,
        accuracyMeters: 14,
        updatedAt: Date.UTC(2026, 10, 24, 7, 57),
        expiresAt: Date.UTC(2026, 10, 24, 8, 12),
        isViewer: false,
      },
      ...(shareLocation ? [{
        id: "customer:claire",
        role: "customer" as const,
        label: "Claire Martin",
        initials: "CM",
        latitude: 38.7962,
        longitude: 0.1558,
        heading: 128,
        accuracyMeters: 18,
        updatedAt: Date.UTC(2026, 10, 24, 7, 55),
        expiresAt: Date.UTC(2026, 10, 24, 8, 10),
        isViewer: true,
      }] : []),
    ],
    viewerSharing: shareLocation,
  };

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.fieldMode = String(field);
    root.dir = rtl ? "rtl" : "ltr";
  }, [theme, field, rtl]);

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return <PortalShell identity={{ name: "Claire Martin", initials: "CM", detail: "Villa Mar · Customer", to: "#settings" }}
      nav={navigation} current="now" accountLabel="Account" closeLabel="Close" navLabel="Customer portal" skipLabel="Skip to content">
    <header className="gallery-intro" id="now">
      <div>
        <p className="gallery-kicker">Design system / portal</p>
        <h1>Beacon Neon UI gallery<span aria-hidden="true">.</span></h1>
        <p className="text-body text-muted">The customer portal in botanical pine, deep evergreen, and electric volt lime with smooth studio lighting.</p>
      </div>
      <span className="gallery-specimen text-caption">Web specimen <bdi>02</bdi></span>
    </header>

    <Specimen id="visit" label="01 / VISIT" title="A visit, at a glance">
      <div className="gallery-grid gallery-visit">
        <LiveCapsule to="#activity" size="hero" source="Reformas Ruiz" reference="BB-1042" clocks={clocks}
          state={{ kind: "live", label: "Crew on the way" }}
          ariaLabel="Crew on the way, arriving 09:10 to 09:20 Spain time. Shared by Mateo at 08:52 Spain time. Open visit."
          provenance="Shared by Mateo · 08:52 Spain time" stageLine={day} />
        <LiveCapsule to="#activity" size="card" source="Terrace door repair" reference="BB-1042" state={{ kind: "quiet", label: "Visit booked" }}
          clocks={clocks} ariaLabel="Visit booked, 09:10 to 09:20 Spain time" provenance="" stageLine={{ ...journey, labelAll: true }} />
      </div>
      <LiveArrivalMap map={sampleMap} now={mapNow} estimates={{ "crew:visit-1": mapArrival }} sharing={shareLocation} onToggleShare={setShareLocation}
        copy={liveMapCopy(createWebTranslator("en").t, "en", "Europe/Madrid")} />
      <div className="gallery-grid gallery-visit" id="activity">
        <Card title="Visit crew"><CrewDots people={crew} status="on-the-way" statusLabel="On the way" /></Card>
        <Card title="Latest stamp"><Stamp kind="crew" title="Arrival estimate shared" actor={{ name: "Mateo Ruiz", role: "Foreman" }} time="08:52 Spain time" dateTime="2026-11-24T08:52:00+01:00" /></Card>
      </div>
    </Specimen>

    <Specimen id="bookings" label="02 / BOOKINGS" title="What needs you">
      <div className="gallery-grid">
        <NeedsYouCard featured status="Quote to review" title="Terrace door repair" detail="Villa Mar · €280.00" deadline={<TwoClock {...visitClock} />} action={{ label: "Review quote", to: "#quote" }} />
        <NeedsYouCard status="Decision due" title="Updated quote" detail="Review a separate change before any additional work begins." deadline="Reply by Fri 27 Nov · Spain time" action={{ label: "Review quote", to: "#quote" }} />
        <Card title="Service windows">
          <StatusBanner title="Waiting for confirmation" detail="Your original visit is still booked." tone="info" />
          <div className="mt-4 grid justify-items-start gap-3"><TwoClock {...visitClock} /><TwoClock {...visitClock} size="label" /><TwoClock {...clocks} size="display" /></div>
        </Card>
      </div>
    </Specimen>

    <Specimen id="lists" label="03 / LISTS" title="Rows, facts and sections">
      <div className="gallery-grid gallery-text">
        <Section title="Bookings" action={<ActionLink to="#lists" variant="secondary">New request</ActionLink>}>
          <RowList label="Bookings">
            <Row to="#visit" title="Terrace door repair" detail="Villa Mar · Reformas Ruiz · BB-1042" status={{ label: "Quote to review", tone: "attention", glyph: "decision" }} end={<TwoClock {...visitClock} />} />
            <Row to="#visit" lead={{ initials: "MR", tone: "b" }} title="Mateo Ruiz" detail="We’ll arrive between 09:10 and 09:20." end="08:52" unreadLabel="Unread:" />
            <Row to="#visit" lead="calendar" title="Cancel or reschedule" />
          </RowList>
        </Section>
        <Card title="Actions and plain rows"><RowList>
          <Row lead="replace" title="Request again" detail="Starts a new request with the same words." onClick={() => setFeedback(true)} />
          <Row title="Withdraw request" onClick={() => {}} pending />
          <Row title="Add to calendar" onClick={() => {}} disabled />
          <Row lead="crew" title="Foreman" detail="Mateo Ruiz" end="Confirmed" />
        </RowList></Card>
        <Section title="Quote facts"><FactList items={[
          { label: "Sent", value: <TwoClock {...visitClock} /> }, { label: "Version", value: "2" }, { label: "Total", value: "€280.00", strong: true },
        ]} /></Section>
        <Card title="Job line"><JobLine {...journey} labelAll /></Card>
      </div>
    </Specimen>

    <Specimen id="page" label="04 / PAGE" title="Header, side column and action">
      <div className="gallery-pages">
        <Page title="Terrace door repair" back={{ to: "#page", label: "Bookings" }} context="BB-1042 · Villa Mar" status={{ label: "Visit booked", tone: "success", glyph: "calendar" }}
          actions={{ primary: { label: "Review quote", to: "#quote" } }}>
          <Card>The action stands in the header on a wide screen and in the bottom bar on a phone.</Card>
        </Page>
        <Page title="Quote" back={{ to: "#page", label: "Back to the job" }} context="Terrace door repair · BB-1042 · Villa Mar" asideFirst
          aside={<Card><p className="text-display">€280.00</p><p className="text-supporting text-muted">Valid until Fri 27 Nov, 18:00 Spain time</p></Card>}
          actions={{ note: "Approval agrees the scope and price. It takes no payment.", primary: { label: "Review and approve", onClick: () => setFeedback(true) }, secondary: { label: "Decline quote", onClick: () => {} } }}>
          <Card title="Scope">Replace the terrace-door rollers and test that the door closes properly.</Card>
        </Page>
        <Page width="form" title="Cancel this booking" back={{ to: "#page", label: "Back to the job" }}
          actions={{ primary: { label: "Cancel this booking", variant: "destructive", onClick: () => {} } }}>
          <Card>A form keeps to 40rem and ends with its action.</Card>
        </Page>
      </div>
    </Specimen>

    <Specimen id="messages" label="05 / READING" title="The exact words stay visible">
      <div className="gallery-grid gallery-text">
        <div className="grid content-start gap-3">
          <TwinBubble author={{ name: "Mateo Ruiz", role: "Foreman" }} time="08:52"
            original={{ text: "Llegaremos a Villa Mar entre las 09:10 y las 09:20.", lang: "es" }}
            reading={{ state: "translated", passage: { text: "We’ll arrive at Villa Mar between 09:10 and 09:20.", lang: "en" }, originalLabel: "Original · Spanish" }} />
          <TwinBubble author={{ name: "Nadia Benali" }} time="08:55" outgoing
            original={{ text: "سأنتظر عند المدخل الرئيسي.", lang: "ar" }} reading={{ state: "pending", label: "Translation pending" }} />
        </div>
        <TwinCard originalShown title="Quote scope" original={{ text: "Sustituir los rodillos de la puerta de la terraza y comprobar su cierre.", lang: "es" }}
          reading={{ state: "translated", passage: { text: "Replace the terrace-door rollers and test that the door closes properly.", lang: "en" },
            translationLabel: "Reading copy · English", originalLabel: "Issued original · Spanish" }}
          footer={<Badge label="Issued original retained" tone="neutral" glyph="decision" />} />
      </div>
    </Specimen>

    <Specimen id="quote" label="06 / QUOTE" title="Compare without guessing">
      <QuoteTable caption="Terrace door repair · Quote comparison" compare
        labels={{ item: "Line item", quantity: "Qty", amount: "Amount", previous: "Version 1", current: "Version 2", missing: "Not included" }}
        lines={[
          { id: "labour", label: "Labour", previous: { quantity: "1", amount: "€160.00" }, current: { quantity: "1", amount: "€160.00" } },
          { id: "rollers", label: "Replacement rollers", previous: { quantity: "2", amount: "€80.00" }, current: { quantity: "2", amount: "€80.00" } },
          { id: "guide", label: "Door guide", changeLabel: "Added in version 2", previous: null, current: { quantity: "1", amount: "€40.00" } },
        ]}
        totals={[{ id: "total", label: "Total", previous: "€240.00", current: "€280.00", emphasis: true }]} />
    </Specimen>

    <Specimen id="settings" label="07 / CONTROLS" title="Built for different conditions">
      <div className="gallery-grid gallery-text">
        <Card title="Fields and actions">
          <div className="gallery-fields">
            <TextField label="Your email address" type="email" autoComplete="email" defaultValue="claire@example.test" hint="Use the address on your booking." />
            <CodeField label="Verification code" defaultValue="18293" error="Enter the full six-digit code." />
            <div className="flex flex-wrap gap-control-gap">
              <Button variant="secondary" onClick={() => setOverlay("dialog")}>Open dialog</Button>
              <Button variant="secondary" onClick={() => setOverlay("sheet")}>Open sheet</Button>
            </div>
          </div>
        </Card>
        <Card title="Choices"><div className="gallery-fields">
          <SegmentedControl hideLabel label="Booking status" options={[{ value: "active", label: "Active" }, { value: "past", label: "Past" }]} value={tab} onValueChange={setTab} />
          <ChoiceGroup label="Choose a visit time" value={visitTime} onValueChange={setVisitTime} options={[
            { value: "morning", label: <TwoClock {...visitClock} />, detail: "The crew arrives within this window." },
            { value: "evening", label: "Tue 24 Nov, 17:00–18:00 Spain time", detail: "No longer available", disabled: true },
          ]} />
          <ChoiceGroup layout="grid" label="What is it about?" value={topic} onValueChange={setTopic}
            options={[{ value: "quality", label: "Work quality" }, { value: "damage", label: "Damage" }, { value: "timing", label: "Timing" }]} />
          <StarRating label="Rate the job" value={stars} onValueChange={setStars} starLabel={count => `${count} of 5`} />
          <StarRating label="Rating, disabled" value={4} onValueChange={() => {}} starLabel={count => `${count} of 5`} disabled />
        </div></Card>
        <Card title="Appearance">
          <div className="gallery-fields">
            <SegmentedControl label="Colour theme" options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} value={theme} onValueChange={setTheme} />
            <SwitchRow label="Field mode" description="Larger controls and an ink-on-lime live surface." checked={field} onCheckedChange={setField} />
            <SwitchRow label="Right-to-left preview" description="Mirror layout and arrows; keep clocks and numbers intact." checked={rtl} onCheckedChange={setRtl} />
          </div>
        </Card>
      </div>
    </Specimen>

    <Specimen id="places" label="08 / STATES" title="Keep the next step clear">
      <div className="gallery-grid gallery-text">
        <EmptyState glyph="pin" title="No other places yet" detail="Add a place before making a request for a different address." action={<ActionLink to="#settings" variant="secondary">Add a place</ActionLink>} />
        <div className="grid content-start gap-3">
          <StatusBanner title={feedback ? "Example updated" : "Example ready"} detail="This gallery does not change real bookings." tone="success" announce="polite" />
          <ErrorState title="Unable to load this information." retryLabel="Try again" onRetry={() => {}} />
          <Dock note="Gallery example, no data is sent" primary={{ label: "Share live update", variant: "live", onClick: () => setFeedback(true) }} />
        </div>
        <LoadingState label="Loading page" />
        <LoadingState shape="list" label="Loading list" />
      </div>
    </Specimen>

    <Dialog title="Review confirmation" description="The provider, version and effect should always be clear before a decision." closeLabel="Close"
      open={overlay === "dialog"} onOpenChange={(open) => !open && setOverlay(null)}
      footer={<div className="flex flex-wrap gap-control-gap">
        <Button variant="secondary" onClick={() => setOverlay(null)}>Cancel</Button>
        <Button onClick={() => setOverlay(null)}>Confirm example</Button>
      </div>}>
      <p>Claire Martin is reviewing the fictional version 2 of the terrace-door repair quote.</p>
    </Dialog>
    <Sheet title="Visit details" closeLabel="Close" open={overlay === "sheet"} onOpenChange={(open) => !open && setOverlay(null)}
      footer={<Dock primary={{ label: "Done", onClick: () => setOverlay(null) }} />}>
      <div className="grid gap-4"><FactList items={[{ label: "Booked visit", value: <TwoClock {...visitClock} /> }]} />
      <CrewDots people={crew} status="confirmed" statusLabel="Crew confirmed" /></div>
    </Sheet>
  </PortalShell>;
}

const root = document.getElementById("gallery");
if (!root) throw new Error("Missing gallery root");
createRoot(root).render(<BrowserRouter><Gallery /></BrowserRouter>);
