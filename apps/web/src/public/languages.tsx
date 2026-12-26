import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import type { PickerOption } from "../ui/picker";
import { FlagIcon } from "./flags";

export const appLanguages: readonly PickerOption<LocaleTag>[] = enabledLocales.map(
  ({ tag, autonym, flag }) => ({ value: tag, name: autonym, flag: <FlagIcon code={flag} />, lang: tag }),
);
