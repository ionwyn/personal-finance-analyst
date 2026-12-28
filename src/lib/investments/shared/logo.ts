/** Up to two letters for a bank or a brokerage without a logo of its own. */
export function logoText(name: string | null | undefined): string {
  return (
    (name ?? "ST")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "ST"
  );
}
