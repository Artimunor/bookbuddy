import type { ScreenPreview } from "../../preview/screens/types";
import { PreviewLocaleProvider } from "../../i18n";
import { WelcomeView } from "./Screen";

const actions = { onStart: () => {}, onMarket: () => {} };

export const previews: ScreenPreview[] = [
  { id: "S-01", state: "welcome", render: () => <WelcomeView {...actions} /> },
  { id: "S-01", state: "portuguese", render: () => (
    <PreviewLocaleProvider initialLocale="pt-PT"><WelcomeView {...actions} /></PreviewLocaleProvider>
  ) },
  { id: "S-01", state: "unsupported-language", render: () => (
    <PreviewLocaleProvider deviceLanguageSupported={false}><WelcomeView {...actions} /></PreviewLocaleProvider>
  ) },
  { id: "S-01", state: "invite-detected", render: () => <WelcomeView link="invite" {...actions} /> },
  { id: "S-01", state: "update-detected", render: () => <WelcomeView link="update" {...actions} /> },
];
