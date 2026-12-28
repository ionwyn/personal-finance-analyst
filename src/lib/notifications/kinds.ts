/** What someone can be told about. Each is a switch in Settings and a column in NotificationSettings. */
export const NOTIFICATION_KINDS = [
  {
    id: "security",
    title: "Sign-in and passkeys",
    detail:
      "When your recovery code is used, a passkey is added or removed, or you sign in somewhere new. These can arrive at night.",
  },
  {
    id: "bank",
    title: "A bank needs you",
    detail:
      "When you have to sign in to a bank again, now or soon, or it hasn't updated for three days.",
  },
  {
    id: "lowBalance",
    title: "Low balance",
    detail: "When your chequing balance could fall below zero in the next 30 days.",
  },
  {
    id: "doubleCharge",
    title: "Double charges",
    detail: "When a shop may have charged you twice, once both charges are final.",
  },
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["id"];
export type NotificationChoices = Record<NotificationKind | "showDetails", boolean>;

/** Until someone changes something. The same as the defaults in the database. */
export const DEFAULT_CHOICES: NotificationChoices = {
  security: true,
  bank: true,
  lowBalance: true,
  doubleCharge: true,
  showDetails: false,
};
