type Bill = { name: string; merchantPattern: string | null };

/** Is this transaction one of the user's confirmed regular bills? */
export function billMatcher(bills: Bill[]) {
  const patterns = bills
    .map((bill) => (bill.merchantPattern ?? bill.name).toUpperCase().trim())
    .filter(Boolean);
  return (txn: { name: string; merchantName: string | null }) => {
    const text = `${txn.name} ${txn.merchantName ?? ""}`.toUpperCase();
    return patterns.some((pattern) => text.includes(pattern));
  };
}
