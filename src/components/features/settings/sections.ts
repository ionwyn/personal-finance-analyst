// Settings section registry. Kept dependency-free so the command palette can
// deep-link to sections without bundling the settings shell.
export const SETTINGS_SECTIONS = [
  { id: "pay-cycle", num: "01", label: "Pay Cycle" },
  { id: "categories", num: "02", label: "Categories & Rules" },
  { id: "connections", num: "03", label: "Connections & Sync" },
  { id: "budgets", num: "04", label: "Budgets & Goals" },
  { id: "calendar", num: "05", label: "Calendar" },
  { id: "display", num: "06", label: "Display & Preferences" },
  { id: "notifications", num: "07", label: "Notifications" },
  { id: "app-offline", num: "08", label: "App & Offline" },
  { id: "security", num: "09", label: "Security" },
  { id: "data", num: "10", label: "Data & Account" },
] as const;

export type SectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

export const SETTINGS_SECTION_IDS: SectionId[] = SETTINGS_SECTIONS.map((s) => s.id);

export function settingsSectionHref(id: SectionId) {
  return `/app/settings?s=${id}`;
}
