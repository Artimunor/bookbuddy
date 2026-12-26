import { Link } from "react-router";
import { Glyph } from "../../ui";
import { usePortal } from "../now/common";
import "./styles.css";

const steps = ["describe", "place", "review"] as const;
export type RequestStep = (typeof steps)[number];

/** `answers` are what the person has given so far; `locked` while a send is unsettled and nothing may change. */
export function RequestSteps({ current, answers = {}, locked }: { current: RequestStep; answers?: { describe?: string; place?: string }; locked?: boolean }) {
  const { t } = usePortal();
  const at = steps.indexOf(current);
  const labels = { describe: t("web.portal.ps.describe"), place: t("web.portal.ps.placeAccess"), review: t("web.portal.ps.review") };
  return <ol className="request-steps">
    {steps.map((step, index) => {
      const answer = step !== "review" && answers[step];
      return <li key={step} data-state={index < at ? "done" : index === at ? "current" : "next"} aria-current={index === at ? "step" : undefined}>
        <span className="request-step-mark" aria-hidden="true">{index < at ? <Glyph name="check" /> : index + 1}</span>
        <div className="request-step-copy">
          {index < at && !locked ? <Link className="text-label" to={`/portal/new/${step}`}>{labels[step]}</Link> : <p className="text-label">{labels[step]}</p>}
          {index < at && answer && <p className="request-step-answer" dir="auto">{answer}</p>}
        </div>
      </li>;
    })}
  </ol>;
}
