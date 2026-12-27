export const SETUP_STEPS = ["bank", "payday", "bills", "buffer"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** The ones someone can say they're done with. A bank is linked or it isn't. */
export const MARKED_STEPS = ["payday", "bills", "buffer"] as const;

export type SetupProgress = Record<SetupStep, boolean>;

export function setupProgress(facts: {
  hasBank: boolean;
  hasPayday: boolean;
  marked: string[];
}): SetupProgress {
  return {
    bank: facts.hasBank,
    payday: facts.hasPayday || facts.marked.includes("payday"),
    bills: facts.marked.includes("bills"),
    buffer: facts.marked.includes("buffer"),
  };
}

export function nextStep(done: SetupProgress): SetupStep | null {
  return SETUP_STEPS.find((step) => !done[step]) ?? null;
}
