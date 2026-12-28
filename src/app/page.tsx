import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/shared/logo";
import { getSession } from "@/lib/session";
import styles from "./landing.module.css";

export const dynamic = "force-dynamic";

const FACTS = [
  {
    title: "It can only read",
    text: "The app never moves money, places trades or changes your accounts.",
  },
  {
    title: "Banks and brokerages",
    text: "Banks connect through Plaid, and brokerages through SnapTrade.",
  },
  {
    title: "How fresh it is",
    text: "Figures can be a little behind. That depends on how often your bank or brokerage updates.",
  },
  {
    title: "Try it first",
    text: "The public demo runs on made-up accounts. There’s nothing to sign up for or connect.",
  },
];

export default async function HomePage() {
  const session = await getSession();
  if (session?.user) redirect("/app");

  return (
    <div className={styles.frame}>
      <header className={styles.topnav}>
        <Logo size={28} />
        WYN Financial
      </header>

      <main className={styles.main}>
        <Logo size={120} className={styles.mark} />
        <h1 className={styles.headline}>
          Banking and investing <em>in one place</em>
        </h1>
        <p className={styles.lede}>
          Connect once. Watch your net worth, spending, and holdings update on a single screen,
          without ever giving anyone the keys to move your money.
        </p>
        <div className={styles.actions}>
          <Link href="/signin" className={`${styles.landingBtn} ${styles.primary}`}>
            Sign in
          </Link>
          <Link href="https://finance-demo.ionwyn.com/app" className={styles.landingBtn}>
            View public demo
          </Link>
          <Link href="/privacy" className={`${styles.landingBtn} ${styles.ghost}`}>
            How we handle your data
          </Link>
        </div>

        <ul className={styles.facts}>
          {FACTS.map((fact) => (
            <li key={fact.title}>
              <h2>{fact.title}</h2>
              <p>{fact.text}</p>
            </li>
          ))}
        </ul>
      </main>

      <footer className={styles.foot}>
        <span>© 2026 WYN Financial</span>
        <span className={styles.spacer} />
        <Link href="/docs">Guides</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/security">Security</Link>
        <Link href="/contact">Contact</Link>
      </footer>
    </div>
  );
}
