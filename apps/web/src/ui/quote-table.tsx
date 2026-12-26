import { useId } from "react";
import type { AuthoredPassage } from "./cards";

type Line = {
  id: string;
  label: string;
  labelLang?: string;
  description?: AuthoredPassage;
  quantity: string;
  amount: string;
};

export type QuoteTableProps = {
  caption: string;
  labels: { item: string; quantity: string; amount: string };
  lines: readonly Line[];
  total?: { label: string; amount: string };
};

export function QuoteTable({ caption, labels, lines, total }: QuoteTableProps) {
  const captionId = useId();
  return (
    <div className="bb-quote-scroll" role="region" aria-labelledby={captionId} tabIndex={0}>
      <table className="bb-quote">
        <caption id={captionId} className="text-section-title">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{labels.item}</th>
            <th scope="col">{labels.quantity}</th>
            <th scope="col">{labels.amount}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => <tr key={line.id}>
            <th scope="row">
              <bdi lang={line.labelLang}>{line.label}</bdi>
              {line.description && <span className="bb-passage block text-supporting text-muted" dir="auto" lang={line.description.lang}>{line.description.text}</span>}
            </th>
            <td><bdi>{line.quantity}</bdi></td>
            <td><bdi>{line.amount}</bdi></td>
          </tr>)}
        </tbody>
        {total && <tfoot>
          <tr>
            <th scope="row">{total.label}</th>
            <td colSpan={2}><bdi>{total.amount}</bdi></td>
          </tr>
        </tfoot>}
      </table>
    </div>
  );
}
