/** A quiet tile in a colour of its own, with letters or a picture that read well on it. */
export const tint = (color: string) => ({
  background: `color-mix(in srgb, ${color} 20%, var(--surface))`,
  color: `color-mix(in srgb, ${color} 55%, var(--text))`,
});
