import styles from "./habits.module.scss";

/** A few lengths to compare, each next to its number. `share` is between 0 and 1. */
export function Bars({ rows }: { rows: { name: string; share: number; value: string }[] }) {
  return (
    <dl className={styles.bars}>
      {rows.map(({ name, share, value }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={styles.bar} aria-hidden="true">
            <i style={{ width: `${share * 100}%` }} />
          </dd>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
