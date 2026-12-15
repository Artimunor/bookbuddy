import { useT } from "../../i18n";
import { Card, ListRow } from "../../ui/controls";

export function MarketEntry({ guest, onPress }: { guest?: boolean; onPress: () => void }) {
  const t = useT();
  return <Card dense><ListRow glyph="users" label={t("shared.market.title")}
    description={guest ? t("shared.market.guestHint") : t("shared.market.intro")} onPress={onPress} /></Card>;
}
