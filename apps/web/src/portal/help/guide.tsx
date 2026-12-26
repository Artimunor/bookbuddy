import { CONTEXT_ROLES, type ContextRole } from "@plannearby/domain";
import { useId } from "react";
import { Glyph, type GlyphName } from "../../ui";
import type { T } from "../now/common";

type Step = { title: string; body: string };
type Guide = {
  glyph: GlyphName;
  about: (t: T) => { name: string; tagline: string; summary: string; where: string };
  steps: (t: T) => readonly Step[];
};

const guides: Record<ContextRole, Guide> = {
  customer: {
    glyph: "home",
    about: t => ({
      name: t("web.portal.help.guide.customer.name"),
      tagline: t("web.portal.help.guide.customer.tagline"),
      summary: t("web.portal.help.guide.customer.summary"),
      where: t("web.portal.help.guide.customer.where"),
    }),
    steps: t => [
      { title: t("web.portal.help.guide.customer.signInTitle"), body: t("web.portal.help.guide.customer.signIn") },
      { title: t("web.portal.help.guide.customer.requestTitle"), body: t("web.portal.help.guide.customer.request") },
      { title: t("web.portal.help.guide.customer.quoteTitle"), body: t("web.portal.help.guide.customer.quote") },
      { title: t("web.portal.help.guide.customer.timeTitle"), body: t("web.portal.help.guide.customer.time") },
      { title: t("web.portal.help.guide.customer.followTitle"), body: t("web.portal.help.guide.customer.follow") },
      { title: t("web.portal.help.guide.customer.changeTitle"), body: t("web.portal.help.guide.customer.change") },
      { title: t("web.portal.help.guide.customer.cancelTitle"), body: t("web.portal.help.guide.customer.cancel") },
      { title: t("web.portal.help.guide.customer.signOffTitle"), body: t("web.portal.help.guide.customer.signOff") },
      { title: t("web.portal.help.guide.customer.problemTitle"), body: t("web.portal.help.guide.customer.problem") },
    ],
  },
  worker: {
    glyph: "van",
    about: t => ({
      name: t("web.portal.help.guide.worker.name"),
      tagline: t("web.portal.help.guide.worker.tagline"),
      summary: t("web.portal.help.guide.worker.summary"),
      where: t("web.portal.help.guide.worker.where"),
    }),
    steps: t => [
      { title: t("web.portal.help.guide.worker.joinTitle"), body: t("web.portal.help.guide.worker.join") },
      { title: t("web.portal.help.guide.worker.availabilityTitle"), body: t("web.portal.help.guide.worker.availability") },
      { title: t("web.portal.help.guide.worker.offerTitle"), body: t("web.portal.help.guide.worker.offer") },
      { title: t("web.portal.help.guide.worker.coverTitle"), body: t("web.portal.help.guide.worker.cover") },
      { title: t("web.portal.help.guide.worker.briefingTitle"), body: t("web.portal.help.guide.worker.briefing") },
      { title: t("web.portal.help.guide.worker.travelTitle"), body: t("web.portal.help.guide.worker.travel") },
      { title: t("web.portal.help.guide.worker.attendanceTitle"), body: t("web.portal.help.guide.worker.attendance") },
      { title: t("web.portal.help.guide.worker.photosTitle"), body: t("web.portal.help.guide.worker.photos") },
      { title: t("web.portal.help.guide.worker.informTitle"), body: t("web.portal.help.guide.worker.inform") },
    ],
  },
  foreman: {
    glyph: "crew",
    about: t => ({
      name: t("web.portal.help.guide.foreman.name"),
      tagline: t("web.portal.help.guide.foreman.tagline"),
      summary: t("web.portal.help.guide.foreman.summary"),
      where: t("web.portal.help.guide.foreman.where"),
    }),
    steps: t => [
      { title: t("web.portal.help.guide.foreman.acceptTitle"), body: t("web.portal.help.guide.foreman.accept") },
      { title: t("web.portal.help.guide.foreman.quoteTitle"), body: t("web.portal.help.guide.foreman.quote") },
      { title: t("web.portal.help.guide.foreman.visitTitle"), body: t("web.portal.help.guide.foreman.visit") },
      { title: t("web.portal.help.guide.foreman.crewTitle"), body: t("web.portal.help.guide.foreman.crew") },
      { title: t("web.portal.help.guide.foreman.briefingTitle"), body: t("web.portal.help.guide.foreman.briefing") },
      { title: t("web.portal.help.guide.foreman.dayTitle"), body: t("web.portal.help.guide.foreman.day") },
      { title: t("web.portal.help.guide.foreman.coverTitle"), body: t("web.portal.help.guide.foreman.cover") },
      { title: t("web.portal.help.guide.foreman.changeTitle"), body: t("web.portal.help.guide.foreman.change") },
      { title: t("web.portal.help.guide.foreman.finishTitle"), body: t("web.portal.help.guide.foreman.finish") },
    ],
  },
  provider_admin: {
    glyph: "decision",
    about: t => ({
      name: t("web.portal.help.guide.admin.name"),
      tagline: t("web.portal.help.guide.admin.tagline"),
      summary: t("web.portal.help.guide.admin.summary"),
      where: t("web.portal.help.guide.admin.where"),
    }),
    steps: t => [
      { title: t("web.portal.help.guide.admin.approvalTitle"), body: t("web.portal.help.guide.admin.approval") },
      { title: t("web.portal.help.guide.admin.inviteTitle"), body: t("web.portal.help.guide.admin.invite") },
      { title: t("web.portal.help.guide.admin.rolesTitle"), body: t("web.portal.help.guide.admin.roles") },
      { title: t("web.portal.help.guide.admin.handoffTitle"), body: t("web.portal.help.guide.admin.handoff") },
      { title: t("web.portal.help.guide.admin.reviewTitle"), body: t("web.portal.help.guide.admin.review") },
      { title: t("web.portal.help.guide.admin.billTitle"), body: t("web.portal.help.guide.admin.bill") },
      { title: t("web.portal.help.guide.admin.paymentTitle"), body: t("web.portal.help.guide.admin.payment") },
      { title: t("web.portal.help.guide.admin.overviewTitle"), body: t("web.portal.help.guide.admin.overview") },
    ],
  },
};

export function roleFromHash(hash: string): ContextRole | undefined {
  return CONTEXT_ROLES.find(role => hash === `#${role}`);
}

export function RoleChooser({ t, role, onChoose }: { t: T; role: ContextRole; onChoose: (role: ContextRole) => void }) {
  const group = useId();
  return <fieldset className="help-roles">
    <legend className="text-label">{t("web.portal.help.guide.choose")}</legend>
    <div className="help-roles-grid">
      {CONTEXT_ROLES.map(value => {
        const { glyph, about } = guides[value];
        const { name, tagline } = about(t);
        return <label key={value} className="bb-choice">
          <input className="sr-only" type="radio" name={group} value={value} checked={value === role} onChange={() => onChoose(value)} />
          <span className="help-role">
            <span className="help-role-icon"><Glyph name={glyph} /></span>
            <span className="min-w-0">
              <span className="block text-label">{name}</span>{" "}
              <span className="help-role-tagline block text-supporting">{tagline}</span>
            </span>
          </span>
        </label>;
      })}
    </div>
  </fieldset>;
}

export function RoleGuide({ t, role }: { t: T; role: ContextRole }) {
  const id = useId();
  const { about, steps } = guides[role];
  const { name, summary, where } = about(t);
  return <section aria-labelledby={id} className="help-columns">
    <div className="help-aside">
      <h2 id={id} className="text-page-title">{name}</h2>
      <p className="help-summary">{summary}</p>
      <div className="help-note text-supporting">
        <Glyph name="info" />
        <div className="space-y-2">
          <p>{where}</p>
          <p>{t("web.portal.help.guide.switchRole")}</p>
        </div>
      </div>
    </div>
    {/* Safari stops announcing a list once its markers are removed, so the role is explicit. */}
    <ol role="list" className="help-steps">
      {steps(t).map(({ title, body }, index) => <li key={title}>
        <span className="help-step-number tabular-nums" aria-hidden="true">{index + 1}</span>
        <div className="space-y-1">
          <h3 className="text-section-title">{title}</h3>
          <p>{body}</p>
        </div>
      </li>)}
    </ol>
  </section>;
}
