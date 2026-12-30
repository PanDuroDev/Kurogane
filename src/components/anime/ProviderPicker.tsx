import { useMemo } from "react";
import {
  PROVIDER_CATEGORIES, SECTION_NAMES, sectionProviders, type ProviderSection,
} from "../../lib/provider-definitions";
import { setSectionProvider } from "../../lib/provider-selection";
import { useRegisteredProviders } from "../../lib/use-registered-providers";
import { Chips } from "../../ui/Chips";
import { said, t } from "../../lib/i18n";

/** The providers of a catalogue page, under their kinds. Nothing when there is no choice. */
export default function ProviderPicker({ section, provider }: { section: ProviderSection; provider: string }) {
  const registered = useRegisteredProviders();
  const groups = useMemo(() => {
    const providers = sectionProviders(section);
    return PROVIDER_CATEGORIES.map((name) => ({
      name: said(name),
      options: providers.filter(({ category }) => category === name).map(({ id, name: label }) => ({ value: id, label })),
    })).filter(({ options }) => options.length > 0);
    // `registered` decides what sectionProviders() gives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, registered]);
  if (groups.flatMap(({ options }) => options).length < 2) return null;
  return (
    <Chips
      label={t("{value} provider", { value: SECTION_NAMES[section] })}
      groups={groups}
      value={provider}
      onChange={(id) => setSectionProvider(section, id)}
    />
  );
}
