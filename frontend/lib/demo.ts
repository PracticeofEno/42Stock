import type { Company, Detail, Metric, Point } from "./types";

export const demoCompanies: Company[] = [
  { corp_code: "demo-manufacturing", name: "예시 제조기업", stock_code: "가상 기업", market: "KOSPI" },
  { corp_code: "demo-shipbuilding", name: "예시 조선기업", stock_code: "가상 기업", market: "KOSPI" },
  { corp_code: "demo-biotech", name: "예시 바이오기업", stock_code: "가상 기업", market: "KOSDAQ" },
];

export function demoDetail(company: Company, basis: string, mode: string): Detail {
  const factor = company.corp_code === "demo-shipbuilding" ? 1.6 : company.corp_code === "demo-biotech" ? 0.55 : 1;
  const multiplier = factor * (basis === "OFS" ? 0.7 : 1);
  const metric = (value: number, stock = false): Metric => ({ value: String(Math.round(value * multiplier * 100_000_000)),
    cumulative: stock ? null : String(Math.round(value * multiplier * 100_000_000)), kind: stock ? "stock" : "flow",
    currency: "KRW", account: "가상 예제 계정", derived: false });
  const points: Point[] = [];
  const shares = 5_000_000;
  for (let year = 2021; year <= 2025; year++) {
    for (let quarter = 1; quarter <= 4; quarter++) {
      if (mode === "annual" && quarter !== 4) continue;
      const step = (year - 2021) * 4 + quarter;
      const isAggregated = mode === "annual" || mode === "ttm";
      const quarterlyRev = 830 + step * 42 + Math.sin(step) * 65;
      const revenue = isAggregated ? quarterlyRev * 4 : quarterlyRev;
      const costOfSales = revenue * 0.70;
      const grossProfit = revenue * 0.30;
      const sga = revenue * 0.185;
      const opProfit = revenue * 0.115;
      const netProfit = revenue * 0.082;
      const equityVal = 2300 + step * 105;
      const assetsVal = 4200 + step * 150;
      const priceVal = Math.round(42000 + step * 2100 + Math.sin(step) * 3500);
      const bpsVal = Math.round((equityVal * 100_000_000 * multiplier) / shares);
      const epsAnnual = Math.round((netProfit * (isAggregated ? 1 : 4) * 100_000_000 * multiplier) / shares);
      const pbrVal = Number((priceVal / bpsVal).toFixed(2));
      const perVal = Number((priceVal / epsAnnual).toFixed(1));

      points.push({ year, quarter, basis, label: mode === "annual" ? String(year) : mode === "ttm" ? `${year} Q${quarter} (TTM)` : `${year} Q${quarter}`,
        receipt: `demo-${step}`, filed_on: `${year + (quarter === 4 ? 1 : 0)}-${quarter === 4 ? "03" : String(quarter * 3 + 2).padStart(2, "0")}-15`,
        end: `${year}-${String(quarter * 3).padStart(2, "0")}-30`, url: "", issues: [], newer_pending: null,
        price: priceVal,
        valuation: { per: perVal, pbr: pbrVal, bps: bpsVal, eps: epsAnnual },
        metrics: {
          revenue: metric(revenue),
          cost_of_sales: metric(costOfSales),
          gross_profit: metric(grossProfit),
          sga: metric(sga),
          operating_profit: metric(opProfit),
          net_profit: metric(netProfit),
          assets: metric(assetsVal, true),
          liabilities: metric(1900 + step * 45, true),
          equity: metric(equityVal, true),
          current_assets: metric(1700 + step * 63, true),
          current_liabilities: metric(1200 + step * 22, true),
          noncurrent_liabilities: metric(700 + step * 23, true),
          cash: metric(450 + step * 24, true),
          short_borrowings: metric(310 + step * 5, true),
          long_borrowings: metric(420 + step * 3, true),
          current_long_debt: metric(110, true),
          bonds: metric(300, true),
          inventory: metric(610, true),
          receivables: metric(750 + step * 12, true),
          operating_cashflow: metric(revenue * 0.18),
          investing_cashflow: metric(-revenue * 0.11),
          financing_cashflow: metric(-revenue * 0.025),
          capex: metric(revenue * 0.09)
        },
        ratios: {
          debt_ratio: ((1900 + step * 45) / equityVal * 100).toFixed(2),
          operating_margin: "11.5",
          net_margin: "8.2",
          cost_ratio: "70.0",
          sga_ratio: "18.5",
          current_ratio: "145.2",
          roe: ((netProfit * (isAggregated ? 1 : 4)) / equityVal * 100).toFixed(2),
          roa: ((netProfit * (isAggregated ? 1 : 4)) / assetsVal * 100).toFixed(2),
        },
        raw: []
      });
    }
  }
  const lastPoint = points.at(-1);
  const order = { label: "사업부 합계 (가상 예제)", is_total: true, total: "880000000000", delivered: "340000000000", backlog: "540000000000" };
  return {
    company, basis, mode, points, filings: [],
    valuation: {
      current_price: lastPoint?.price ?? 84000,
      market_cap: `${Math.round((lastPoint?.price ?? 84000) * shares / 100_000_000).toLocaleString("ko-KR")}억원`,
      per: lastPoint?.valuation?.per ?? 12.4,
      pbr: lastPoint?.valuation?.pbr ?? 1.35,
      eps: lastPoint?.valuation?.eps ?? 6750,
      bps: lastPoint?.valuation?.bps ?? 62000,
      dividend_yield: 2.1
    },
    orders: { receipt: "demo", filed_on: "2026-03-15",
      period: { end: "2025-12-31" }, url: "", status: "extracted", issues: [], tables: [{ filename: "가상 예제",
        table_index: 1, status: "extracted", unit: "백만원", currency: "KRW", context: "가상 예제 · 해양 사업부",
        scope: "사업부 표 범위", summary: order, rows: [
          { label: "프로젝트 A", is_total: false, total: "500000000000", delivered: "200000000000", backlog: "300000000000" },
          { label: "프로젝트 B", is_total: false, total: "380000000000", delivered: "140000000000", backlog: "240000000000" }, order] }] }
  };
}
