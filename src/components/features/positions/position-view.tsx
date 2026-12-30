"use client";

import { OnScroll } from "@/components/shared/on-scroll";
import { useEffect, useState } from "react";

import type { PositionDetail } from "@/lib/investments/types";
import { isLikelyUsListed } from "@/lib/valafi/symbols";

import { SECTIONS } from "./format";
import { PositionSupplyChain } from "./position-supply-chain";
import { DecisionDeferred, FundamentalsLive, NewsList } from "./position-market";
import { PriceChartDynamic, TechnicalsPanelDynamic } from "./position-market-dynamic";
import {
  EarningsPanel,
  FilingsPanel,
  FinancialsPanel,
  hasIntel,
  InsiderPanel,
  PeersPanel,
  RecMomentumPanel,
} from "./position-intel";
import { AnalystPanel, DividendsPanel } from "./position-street";
import { Activity } from "./sections/activity";
import { Exposure } from "./sections/exposure";
import { Hero } from "./sections/hero";
import { Nav } from "./sections/nav";
import { Ownership } from "./sections/ownership";
import { Performance } from "./sections/performance";
import { Rail } from "./sections/rail";
import { Section } from "./sections/section";

export function PositionView({
  data: p,
  canLookUp,
}: {
  data: PositionDetail;
  /** Whether this person may ask for supply chains. Demo visitors can't. */
  canLookUp: boolean;
}) {
  const [active, setActive] = useState("overview");
  const showIntel = p.intel != null && hasIntel(p.intel);
  const showSupplyChain = canLookUp && isLikelyUsListed(p.symbol) && !p.isFund;

  const navExclude = [
    ...(showIntel ? [] : ["intel"]),
    ...(showSupplyChain ? [] : ["supply-chain"]),
  ];

  const jump = (id: string) => {
    setActive(id);
    const el = document.getElementById("pos-sec-" + id);
    if (el) {
      const y = el.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: y, behavior: "smooth" });
    }
  };

  useEffect(() => {
    const onScroll = () => {
      const sections = SECTIONS.flatMap(([id]) => {
        const top = document.getElementById("pos-sec-" + id)?.getBoundingClientRect().top;
        return top === undefined ? [] : [{ id, top }];
      });
      const page = document.documentElement;
      const isAtEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 4;
      // The last one that has reached the top of the screen. The final ones can be too short to.
      const reached = isAtEnd ? sections : sections.filter(({ top }) => top < 340);
      setActive((reached.at(-1) ?? sections[0]).id);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.scrollTo({ top: 0 });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="pos-page">
      <Hero p={p} />
      <div className="pos-nav-wrap">
        <Nav active={active} onJump={jump} exclude={navExclude.length ? navExclude : undefined} />
      </div>
      <div className="pos-grid">
        <div className="pos-main">
          <Section
            id="overview"
            eyebrow="Overview"
            title="Price, my cost basis & trades"
            meta={
              p.marketData?.series.length
                ? `${p.marketData.series.length} trading days of history`
                : "no price history for this one"
            }
          >
            <div className="panel">
              <div className="panel-body" style={{ padding: "8px 4px 8px" }}>
                <PriceChartDynamic
                  md={p.marketData}
                  avgNative={p.avgNative}
                  activity={p.activity}
                />
              </div>
            </div>
          </Section>

          <Section
            id="performance"
            eyebrow="Personal performance"
            title="How this position has performed for me"
            meta="all amounts CAD"
          >
            <Performance p={p} periods={p.marketData?.periods ?? null} />
          </Section>

          <Section
            id="ownership"
            eyebrow="Ownership"
            title="Where I hold this position"
            meta={`${p.lots.length} ${p.lots.length > 1 ? "lots" : "lot"} across ${
              new Set(p.lots.map((l) => l.institution)).size
            } institution${new Set(p.lots.map((l) => l.institution)).size > 1 ? "s" : ""}`}
          >
            <Ownership p={p} />
          </Section>

          <Section
            id="activity"
            eyebrow="Activity"
            title="Trades, dividends & income"
            meta="filter by type or account"
          >
            <Activity p={p} />
          </Section>

          <Section
            id="exposure"
            eyebrow="Exposure"
            title="Contribution to portfolio & classification"
          >
            <Exposure p={p} />
          </Section>

          <Section
            id="fundamentals"
            eyebrow="Fundamentals"
            title={p.isFund ? "Fund profile & costs" : "Business & valuation"}
          >
            <div className="pos-stack">
              <FundamentalsLive md={p.marketData} isFund={p.isFund} />
              {p.intel && <FinancialsPanel financials={p.intel.financials} />}
              <AnalystPanel md={p.marketData} />
              <DividendsPanel md={p.marketData} currency={p.currency} units={p.totalUnits} />
            </div>
          </Section>

          {showIntel && p.intel && (
            <Section
              id="intel"
              eyebrow="Street intelligence"
              title="Earnings, analysts, insiders & filings"
              meta="third-party data — not advice"
            >
              <div className="pos-stack">
                <EarningsPanel earnings={p.intel.earnings} />
                <RecMomentumPanel recTrends={p.intel.recTrends} />
                <InsiderPanel insiders={p.intel.insiders} />
                <PeersPanel peerRows={p.intel.peerRows} />
                <FilingsPanel filings={p.intel.filings} />
              </div>
            </Section>
          )}

          <Section
            id="technicals"
            eyebrow="Technicals"
            title="Optional context"
            meta="secondary for long-hold investors"
          >
            <OnScroll height={72}>
              <TechnicalsPanelDynamic md={p.marketData} />
            </OnScroll>
          </Section>

          <Section id="news" eyebrow="News & events" title="Curated, relevance-weighted">
            <NewsList md={p.marketData} symbol={p.symbol} name={p.name} />
          </Section>

          <Section
            id="decision"
            eyebrow="Decision support"
            title="Cases & scenarios"
            meta="analysis — not financial advice"
          >
            <DecisionDeferred p={p} />
          </Section>

          {showSupplyChain && (
            <Section
              id="supply-chain"
              eyebrow="Supply chain"
              title="Suppliers, customers & competitors"
              meta="Vala-Fi · extracted from SEC filings"
            >
              <PositionSupplyChain symbol={p.symbol} name={p.name} />
            </Section>
          )}

          <div className="foot-note" style={{ marginTop: 24 }}>
            <span>Personal-ownership view. Figures reflect your last brokerage sync.</span>
            <span>Not financial advice</span>
          </div>
        </div>
        <Rail p={p} />
      </div>
    </div>
  );
}
