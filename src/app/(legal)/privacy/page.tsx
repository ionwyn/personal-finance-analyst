import type { Metadata } from "next";

import styles from "../legal.module.css";

export const metadata: Metadata = {
  title: "Privacy Policy — WYN Financial",
  description:
    "How WYN Financial collects, uses, stores, and protects your financial and account information.",
};

export default function PrivacyPage() {
  return (
    <article className={styles.doc}>
      <header className={styles.docHead}>
        <div className={styles.eyebrow}>Legal · Privacy</div>
        <h1>Privacy Policy</h1>
        <div className={styles.meta}>
          <span>
            Effective <strong>26 December 2026</strong>
          </span>
          <span>
            Last updated <strong>27 December 2026</strong>
          </span>
        </div>
      </header>

      <section className={styles.section}>
        <p className={styles.lead}>
          WYN Financial (&ldquo;we&rdquo;, &ldquo;us&rdquo;) operates a read-only personal finance
          dashboard that aggregates your bank, card, and brokerage accounts onto a single screen.
          This policy explains what information we process, why we process it, and the controls you
          have over it.
        </p>
        <div className={styles.callout}>
          <strong>The short version.</strong> We display your own financial data back to you. We
          never move money or place trades. We do not sell your data, and we do not use it for
          advertising. Account credentials are never seen or stored by us — they are handled by our
          regulated data providers.
        </div>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>01</span> Scope
        </h2>
        <p>
          This policy applies to the WYN Financial dashboard and its supporting services. It does
          not cover the practices of third parties whose services you choose to connect, including
          your financial institutions and our data aggregation providers, each of which maintains
          its own privacy policy.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>02</span> Information we collect
        </h2>

        <h3>Identity and account data</h3>
        <p>
          You sign in with a passkey kept on your own device. We store your email address, your name
          if we have it, and the public half of each passkey, with its type and the date it was
          added. We never receive your face, fingerprint, or device passcode. Access to the private
          workspace is further restricted to an explicit allowlist of approved email addresses.
        </p>

        <h3>Sign-in records</h3>
        <p>
          To protect your account, we record when you sign in or out, confirm it&rsquo;s you or
          download your data, failed attempts, and changes to your passkeys and recovery code,
          together with the time, the IP address, and the type of browser and device. These records
          are kept for 180 days.
        </p>
        <p>
          To stop abuse, we also count how many requests come from one network address, or how many
          questions a person asks the Cloud assistant. We keep only the count, under a scrambled key
          instead of the address or the name, and clear it once a day.
        </p>

        <h3>Financial account data</h3>
        <p>
          When you link an institution, we retrieve and store the financial data needed to power
          your dashboard. Depending on the account type, this includes:
        </p>
        <ul>
          <li>Account names, types, masked numbers, and the connecting institution</li>
          <li>Current and available balances, captured as point-in-time snapshots</li>
          <li>Transaction history, including amount, date, description, merchant, and category</li>
          <li>Brokerage holdings, positions, and related portfolio details</li>
        </ul>

        <h3>Operational data</h3>
        <p>
          To keep your data fresh and to support troubleshooting, we retain technical records such
          as synchronisation timestamps, record counts, connection status, and error codes returned
          by our providers.
        </p>

        <h3>Notifications, only if you turn them on</h3>
        <p>
          We store the address your browser gives us for sending it messages, its encryption keys,
          the type of browser and device, what you chose to hear about, your timezone, and which
          alerts we have already sent. Turning notifications off, or signing out, deletes that
          browser&rsquo;s address.
        </p>

        <h3>Usage data, only if you agree</h3>
        <p>
          We record how you use the app only after you turn this on yourself. It is off by default,
          and it is a separate choice for each person, including people who share a workspace. If
          you agree, we record which pages and features you use, when and for how long, how quickly
          pages load, where something goes wrong, and whether you use a phone, tablet, or computer.
          Settings lists every item. These records never include amounts, merchants, account names,
          holdings, search text, or anything you ask the assistant, and we never record your screen.
          They carry a random identifier instead of your name or email.
        </p>

        <h3>Your own habits, only if you turn them on</h3>
        <p>
          The Habits page is a separate choice, also off by default. If you turn it on, we store
          when you open your portfolio, which securities you read about and for how long, your
          watchlist changes, and the decisions you write down. The app shows this to you alone. It
          is never part of usage data and is not sent to any other company beyond those that host
          the app.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>03</span> How we collect financial data
        </h2>
        <p>
          We do not ask for, see, or store your online banking credentials. Account connections are
          established and maintained by regulated data aggregation providers:
        </p>
        <ul>
          <li>
            <strong>Personal banking</strong> connections are handled by{" "}
            <a href="https://plaid.com/legal/" target="_blank" rel="noopener noreferrer">
              Plaid
            </a>
            .
          </li>
          <li>
            <strong>Brokerage</strong> connections are handled by{" "}
            <a href="https://snaptrade.com/legal" target="_blank" rel="noopener noreferrer">
              SnapTrade
            </a>
            .
          </li>
        </ul>
        <p>
          You authenticate directly with these providers. They return a scoped, read-only access
          token that allows us to retrieve the data described above. Your use of these connections
          is also governed by each provider&rsquo;s own privacy policy.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>04</span> How we use your information
        </h2>
        <p>We process your information solely to provide the service. Specifically, to:</p>
        <ul>
          <li>Authenticate you and secure access to your workspace</li>
          <li>Display balances, cash flow, spending, and holdings on your dashboard</li>
          <li>Calculate analytics such as net worth trends and category breakdowns</li>
          <li>Keep connected accounts synchronised on a scheduled and on-demand basis</li>
          <li>Diagnose connection failures and maintain the reliability of the service</li>
          <li>
            Improve features and page speed, using usage data from people who agreed to it. That
            includes showing some of them a new version of something, to see whether it works better
          </li>
          <li>Suggest features you haven&rsquo;t used, if you agreed to usage tracking</li>
        </ul>
        <p>
          We do not sell or rent your personal or financial data, and we do not use it for
          advertising, profiling for third parties, or any purpose unrelated to operating your
          dashboard.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>05</span> Storage and protection
        </h2>
        <p>
          Your financial data is stored in a PostgreSQL database under our control. Provider access
          tokens are encrypted at rest using AES-256-GCM with a unique initialisation vector per
          record. Data in transit is protected with industry-standard TLS encryption. Each
          tenant&rsquo;s data is logically isolated so that one workspace cannot access another.
          Additional detail is available on our <a href="/security">Security</a> page.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>06</span> Sharing and disclosure
        </h2>
        <p>We disclose information only in the limited circumstances below:</p>
        <ul>
          <li>
            <strong>Data providers</strong> — Plaid and SnapTrade, strictly to establish and
            maintain the account connections you authorise
          </li>
          <li>
            <strong>Infrastructure providers</strong> — hosting and database services that operate
            the application on our behalf under confidentiality obligations
          </li>
          <li>
            <strong>OpenAI</strong> — only if you choose the cloud model in the assistant. It
            receives your question, the conversation so far, and the figures needed to answer, which
            can include merchant names, amounts, and account names. We remove email addresses, phone
            numbers, and long account numbers first, and ask OpenAI not to store the exchange. It
            may still keep it for a limited time under{" "}
            <a
              href="https://openai.com/policies/privacy-policy/"
              target="_blank"
              rel="noopener noreferrer"
            >
              its own policy
            </a>
            . The local model sends nothing to anyone
          </li>
          <li>
            <strong>Market data providers</strong> — Yahoo Finance, Finnhub, Financial Modeling
            Prep, Twelve Data, Vala-Fi, and the U.S. Securities and Exchange Commission receive the
            ticker symbols of securities you hold or look up, so that we can show prices, news, and
            company information. They do not receive your name, your balances, or how much you hold.
            The one exception is Vala-Fi portfolio monitoring, which you start yourself: it sends
            your largest holdings and the share each one makes up. The Commission also receives the
            app operator&rsquo;s email address, which it requires as a contact. For accounts in
            another currency, the Bank of Canada is asked for exchange rates by currency and date
          </li>
          <li>
            <strong>Usage analytics providers</strong> — only if you agreed to usage tracking, and
            without your name or email: Vercel, which hosts the app, and PostHog where it is
            enabled. Settings names the ones in use
          </li>
          <li>
            <strong>Browser makers</strong> — only if you turn on notifications: the company behind
            your browser, such as Apple, Google, Mozilla, or Microsoft, delivers them. They are
            encrypted for your device, so it cannot read them, but it can see that we sent
            something, when, and to which browser. Unless you choose to show details, a notification
            names no bank, shop, or amount
          </li>
          <li>
            <strong>Legal compliance</strong> — where disclosure is required by applicable law,
            regulation, or valid legal process
          </li>
        </ul>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>07</span> Data retention
        </h2>
        <p>
          We retain your financial data for as long as the corresponding account connection remains
          active, so that historical trends and balance snapshots stay available to you.
        </p>
        <ul>
          <li>
            <strong>When you unlink a bank or brokerage</strong>, its accounts, balances,
            transactions, holdings, history, and encrypted tokens are deleted from our database
            straight away. If a brokerage stopped listing an account before you unlinked it, that
            account&rsquo;s history is deleted once no brokerage is linked
          </li>
          <li>
            <strong>When you close your workspace</strong>, under Settings &rarr; Data &amp;
            Account, we disconnect every institution and delete all of the workspace&rsquo;s data,
            together with your passkeys, sign-in records, usage records, and habits
          </li>
          <li>
            <strong>When you delete your account</strong>, in the same place, if you share the
            owner&rsquo;s workspace, which only the owner can close. Your passkeys, sign-in records,
            usage records, and habits are deleted, and the shared accounts and transactions stay
            with the owner
          </li>
          <li>
            <strong>If your access is removed</strong>, your bank connections end straight away, and
            your data is deleted 30 days later unless your access is given back
          </li>
        </ul>
        <p>
          Some things outlast this. The record of who was given access, and when it ended, keeps
          your email address. Backups made earlier still contain your data until they are deleted.
          Data already sent to the providers listed above is kept under their own policies, and that
          includes a portfolio registered with Vala-Fi.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>08</span> Your rights and choices
        </h2>
        <p>
          Subject to applicable law, you may request to access, export, correct, or delete your
          personal data, and you may disconnect any linked account at any time. You can export your
          data, and close your workspace or delete your account, yourself under Settings &rarr; Data
          &amp; Account. For anything else, contact us using the details below. We will respond
          within a reasonable timeframe.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>09</span> Sessions and cookies
        </h2>
        <p>
          We use an essential session cookie to keep you signed in, for at most 24 hours. Two more
          essential cookies exist for a few minutes while you sign in or create a passkey. Another
          holds your browser&rsquo;s timezone, so that &ldquo;today&rdquo; is today where you are.
          One more stays for up to 400 days after you sign in. It only marks the browser as one you
          have used before, so that we can tell you about a sign-in from a new one. We do not use
          advertising or third-party tracking cookies, and we do not run analytics that profile your
          activity across other sites. Pages you can open without signing in load no analytics at
          all.
        </p>
        <p>
          If you turn on offline copies, summaries of some pages are kept on that device only. They
          are encrypted, and only your passkey opens them. Signing out deletes them.
        </p>
        <p>
          If you agreed to usage tracking, those records are kept in the same database as your
          workspace, and in our own analytics system where one is running, for 180 days. Under
          Settings &rarr; Data &amp; Account you can see them, download them, delete them, or turn
          tracking off at any time. Deleting covers both places, although daily totals that identify
          nobody are kept. It also replaces your random identifier, so copies already held by an
          analytics provider can no longer be matched to you. If we start to record something new,
          tracking stops until you agree again.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>10</span> Public demo mode
        </h2>
        <p>
          The public demo is populated entirely with sample data and requires no account connection
          and no sign-in. No real financial information is collected, displayed, or stored when you
          use the demo.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>11</span> Children&rsquo;s privacy
        </h2>
        <p>
          The service is intended for adults and is not directed to anyone under the age of 18. We
          do not knowingly collect personal information from children.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>12</span> Changes to this policy
        </h2>
        <p>
          We may update this policy from time to time. When we do, we will revise the &ldquo;Last
          updated&rdquo; date above. Material changes will be communicated through the service.
          Continued use after an update constitutes acceptance of the revised policy.
        </p>
      </section>

      <section className={styles.section}>
        <h2>
          <span className={styles.idx}>13</span> Contact us
        </h2>
        <p>
          Questions about this policy or requests regarding your data can be sent to{" "}
          <a href="mailto:sean.ionwyn@gmail.com">sean.ionwyn@gmail.com</a>. See our{" "}
          <a href="/contact">Contact</a> page for more ways to reach us.
        </p>
      </section>
    </article>
  );
}
