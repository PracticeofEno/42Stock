"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Maximize2, Table2, X } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Point, Orders } from "@/lib/types";

type Series = { key: string; label: string; color: string; ratio?: boolean; line?: boolean; multiple?: boolean; price?: boolean };
type ChartSpec = {
  id: string;
  title: string;
  description: string;
  primary: string;
  series: Series[];
  stacked?: boolean;
  isRatioPrimary?: boolean;
  isPricePrimary?: boolean;
};
type ChartRow = Record<string, string | number | null | undefined> & { label: string; period?: string; receipt?: string };
export type ChartUnit = "억" | "백만";

const charts: Record<string, ChartSpec> = {
  revenue: {
    id: "revenue", title: "매출액", description: "기업의 외형 매출 규모",
    primary: "revenue",
    series: [{ key: "revenue", label: "매출액", color: "#9f9de8" }]
  },
  operating: {
    id: "operating", title: "영업이익", description: "영업활동의 본업 이익과 수익성",
    primary: "operating_profit",
    series: [
      { key: "operating_profit", label: "영업이익", color: "#79bfa2" },
      { key: "operating_margin", label: "영업이익률", color: "#eab94d", ratio: true, line: true }
    ]
  },
  net: {
    id: "net", title: "당기순이익", description: "최종 순이익과 매출 대비 비율",
    primary: "net_profit",
    series: [
      { key: "net_profit", label: "당기순이익", color: "#e99ab2" },
      { key: "net_margin", label: "순이익률", color: "#eab94d", ratio: true, line: true }
    ]
  },
  cost_structure: {
    id: "cost_structure", title: "비용 구조", description: "매출원가·판관비의 구성과 매출원가율",
    primary: "cost_of_sales", stacked: true,
    series: [
      { key: "cost_of_sales", label: "매출원가", color: "#e99ab2" },
      { key: "sga", label: "판매관리비", color: "#9f9de8" },
      { key: "operating_profit", label: "영업이익", color: "#79bfa2" },
      { key: "cost_ratio", label: "매출원가율", color: "#eab94d", ratio: true, line: true }
    ]
  },
  balance: {
    id: "balance", title: "재무현황", description: "자본과 부채의 구성 및 안정성",
    primary: "assets", stacked: true,
    series: [
      { key: "equity", label: "자본총계", color: "#8ea7ea" },
      { key: "liabilities", label: "부채총계", color: "#79bfa2" },
      { key: "debt_ratio", label: "부채비율", color: "#eab94d", ratio: true, line: true }
    ]
  },
  cashflow: {
    id: "cashflow", title: "현금흐름", description: "영업·투자·재무 활동별 현금 유입과 유출",
    primary: "operating_cashflow",
    series: [
      { key: "operating_cashflow", label: "영업활동", color: "#79bfa2", line: true },
      { key: "investing_cashflow", label: "투자활동", color: "#e99ab2", line: true },
      { key: "financing_cashflow", label: "재무활동", color: "#8ea7ea", line: true }
    ]
  },
  fcf: {
    id: "fcf", title: "잉여현금흐름(FCF)", description: "영업현금흐름에서 설비투자(CAPEX)를 차감한 실질 현금 창출력",
    primary: "fcf",
    series: [
      { key: "fcf", label: "잉여현금흐름(FCF)", color: "#8ea7ea" },
      { key: "operating_cashflow", label: "영업현금흐름", color: "#79bfa2", line: true },
      { key: "capex", label: "유형자산취득(CAPEX)", color: "#eab94d", line: true }
    ]
  },
  working: {
    id: "working", title: "운전자산", description: "현금·재고·매출채권의 유동성 흐름",
    primary: "cash",
    series: [
      { key: "cash", label: "현금성자산", color: "#9f9de8", line: true },
      { key: "inventory", label: "재고자산", color: "#eab94d", line: true },
      { key: "receivables", label: "매출채권", color: "#79bfa2", line: true }
    ]
  },
  debt: {
    id: "debt", title: "부채 구성", description: "유동부채와 비유동부채의 만기 구조",
    primary: "liabilities", stacked: true,
    series: [
      { key: "current_liabilities", label: "유동부채", color: "#9f9de8" },
      { key: "noncurrent_liabilities", label: "비유동부채", color: "#b8b6ef" }
    ]
  },
  borrowing: {
    id: "borrowing", title: "차입금 내역", description: "공시에서 식별한 단기/장기 차입금 항목",
    primary: "short_borrowings",
    series: [
      { key: "short_borrowings", label: "단기차입금", color: "#8ea7ea" },
      { key: "long_borrowings", label: "장기차입금", color: "#79bfa2" },
      { key: "current_long_debt", label: "유동성 장기부채", color: "#eab94d" }
    ]
  },
  net_debt: {
    id: "net_debt", title: "순차입금", description: "총차입금에서 현금성자산을 차감한 실질 부채 부담",
    primary: "net_debt",
    series: [
      { key: "total_borrowings", label: "총차입금", color: "#e99ab2" },
      { key: "cash", label: "현금성자산", color: "#79bfa2" },
      { key: "net_debt", label: "순차입금", color: "#8ea7ea", line: true }
    ]
  },
  dupont: {
    id: "dupont", title: "ROE 듀퐁분석", description: "순이익률 × 총자산회전율 × 재무레버리지의 3대 요소 분해",
    primary: "roe", isRatioPrimary: true,
    series: [
      { key: "roe", label: "ROE", color: "#8ea7ea", ratio: true },
      { key: "net_margin", label: "순이익률", color: "#e99ab2", ratio: true, line: true },
      { key: "asset_turnover", label: "총자산회전율(우)", color: "#79bfa2", ratio: true, line: true },
      { key: "leverage", label: "재무레버리지(우)", color: "#eab94d", ratio: true, line: true }
    ]
  },
  profitability: {
    id: "profitability", title: "수익성 지표 (ROE · ROA)", description: "자기자본이익률(ROE) 및 총자산이익률(ROA)",
    primary: "roe", isRatioPrimary: true,
    series: [
      { key: "roe", label: "ROE", color: "#8ea7ea", ratio: true, line: true },
      { key: "roa", label: "ROA", color: "#79bfa2", ratio: true, line: true }
    ]
  },
  pbr_band: {
    id: "pbr_band", title: "PBR 밴드", description: "주가순자산비율(PBR) 배수와 수정주가 추이",
    primary: "price", isPricePrimary: true,
    series: [
      { key: "pbr", label: "PBR (좌, 배)", color: "#e99ab2", ratio: true, line: true, multiple: true },
      { key: "price", label: "수정주가 (우, 원)", color: "#546494", line: true, price: true }
    ]
  },
  per_band: {
    id: "per_band", title: "PER 밴드", description: "주가수익비율(PER) 배수와 수정주가 추이",
    primary: "price", isPricePrimary: true,
    series: [
      { key: "per", label: "PER (좌, 배)", color: "#eab94d", ratio: true, line: true, multiple: true },
      { key: "price", label: "수정주가 (우, 원)", color: "#546494", line: true, price: true }
    ]
  }
};

function ratio(point: Point, key: string): number | null {
  if (key === "net_margin") {
    const revenue = point.metrics.revenue, profit = point.metrics.net_profit;
    return revenue?.value != null && profit?.value != null && revenue.currency === profit.currency && Number(revenue.value) > 0
      ? (Number(profit.value) / Number(revenue.value)) * 100 : null;
  }
  if (key === "cost_ratio") {
    const r = point.ratios.cost_ratio;
    if (r != null) return Number(r);
    const rev = point.metrics.revenue?.value, cost = point.metrics.cost_of_sales?.value;
    return (rev && cost && Number(rev) > 0) ? (Number(cost) / Number(rev)) * 100 : null;
  }
  if (key === "sga_ratio") {
    const r = point.ratios.sga_ratio;
    if (r != null) return Number(r);
    const rev = point.metrics.revenue?.value, sga = point.metrics.sga?.value;
    return (rev && sga && Number(rev) > 0) ? (Number(sga) / Number(rev)) * 100 : null;
  }
  if (key === "roe") {
    const r = point.ratios.roe;
    if (r != null) return Number(r);
    const eq = point.metrics.equity?.value, net = point.metrics.net_profit?.value;
    return (eq && net && Number(eq) > 0) ? (Number(net) / Number(eq)) * 100 : null;
  }
  if (key === "roa") {
    const r = point.ratios.roa;
    if (r != null) return Number(r);
    const ast = point.metrics.assets?.value, net = point.metrics.net_profit?.value;
    return (ast && net && Number(ast) > 0) ? (Number(net) / Number(ast)) * 100 : null;
  }
  if (key === "asset_turnover") {
    const rev = point.metrics.revenue?.value, ast = point.metrics.assets?.value;
    return (rev && ast && Number(ast) > 0) ? Number(((Number(rev) / Number(ast)) * 100).toFixed(1)) : null;
  }
  if (key === "leverage") {
    const ast = point.metrics.assets?.value, eq = point.metrics.equity?.value;
    return (ast && eq && Number(eq) > 0) ? Number(((Number(ast) / Number(eq)) * 100).toFixed(1)) : null;
  }
  if (key === "pbr") return point.valuation?.pbr ?? null;
  if (key === "per") return point.valuation?.per ?? null;

  const value = point.ratios[key];
  return value == null ? null : Number(value);
}

function amount(point: Point | undefined, key: string, unit: ChartUnit): number | null {
  if (!point) return null;
  const divisor = unit === "억" ? 100_000_000 : 1_000_000;

  if (key === "fcf") {
    const ocf = amount(point, "operating_cashflow", unit);
    const capex = amount(point, "capex", unit);
    if (ocf != null && capex != null) return ocf - capex;
    return ocf;
  }
  if (key === "total_borrowings") {
    const sb = amount(point, "short_borrowings", unit) ?? 0;
    const lb = amount(point, "long_borrowings", unit) ?? 0;
    const cld = amount(point, "current_long_debt", unit) ?? 0;
    const b = amount(point, "bonds", unit) ?? 0;
    const cb = amount(point, "current_bonds", unit) ?? 0;
    const total = sb + lb + cld + b + cb;
    return total > 0 ? total : null;
  }
  if (key === "net_debt") {
    const tb = amount(point, "total_borrowings", unit);
    const cash = amount(point, "cash", unit) ?? 0;
    if (tb != null) return tb - cash;
    return null;
  }
  if (key === "price") {
    return point.price ?? null;
  }

  const metric = point.metrics[key];
  return metric?.currency === "KRW" && metric.value != null ? Number(metric.value) / divisor : null;
}

function number(value: number | null | undefined, digits = 1) {
  return value == null || !Number.isFinite(value) ? "—" : value.toLocaleString("ko-KR", { maximumFractionDigits: digits });
}

function chartLabel(point: Pick<Point, "year" | "quarter" | "label">) {
  return point.label.includes("Q") ? `${String(point.year).slice(-2)} Q${point.quarter}` : String(point.year);
}

export function FinancialGrid({ points, current, group, unit, onSelect }: {
  points: Point[]; current?: Point; group: "overview" | "financial" | "debt" | "valuation"; unit: ChartUnit; onSelect: (receipt: string) => void;
}) {
  const ids = group === "valuation"
    ? ["dupont", "profitability", "pbr_band", "per_band"]
    : group === "debt"
    ? ["balance", "debt", "borrowing", "net_debt", "working"]
    : group === "financial"
    ? ["revenue", "operating", "net", "cost_structure", "balance", "cashflow", "fcf", "working"]
    : ["revenue", "operating", "net", "cost_structure", "balance", "fcf"];

  return <div className={`visual-grid ${group === "debt" || group === "valuation" ? "debt-grid" : ""}`}>
    {ids.map(id => <MetricChart key={id} spec={charts[id]} points={points} current={current} unit={unit} onSelect={onSelect} />)}
  </div>;
}

function MetricChart({ spec, points, current, unit, onSelect }: {
  spec: ChartSpec; points: Point[]; current?: Point; unit: ChartUnit; onSelect: (receipt: string) => void;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [table, setTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const selected = current || points.at(-1);
  const previous = selected && points.find(p => p.year === selected.year - 1 && p.quarter === selected.quarter);

  const isRatio = spec.isRatioPrimary;
  const isPrice = spec.isPricePrimary;

  const value = isRatio ? ratio(selected as Point, spec.primary) : amount(selected, spec.primary, unit);
  const prior = isRatio && previous ? ratio(previous, spec.primary) : amount(previous, spec.primary, unit);
  const change = value != null && prior != null && prior !== 0 ? ((value - prior) / Math.abs(prior)) * 100 : null;

  const primarySeries = spec.series.find(s => s.key === spec.primary);
  const values: ChartRow[] = [];
  const annual = points[0] && !points[0].label.includes("Q");
  const first = points[0], last = points.at(-1);

  if (first && last) {
    const start = annual ? first.year : first.year * 4 + first.quarter - 1;
    const end = annual ? last.year : last.year * 4 + last.quarter - 1;
    for (let position = start; position <= end; position++) {
      const year = annual ? position : Math.floor(position / 4);
      const quarter = annual ? 4 : (position % 4) + 1;
      const point = points.find(p => p.year === year && p.quarter === quarter);
      const label = annual ? String(year) : `${year} Q${quarter}`;
      values.push({
        label: chartLabel({ year, quarter, label }),
        period: label,
        receipt: point?.receipt,
        ...Object.fromEntries(spec.series.map(s => [
          s.key,
          point
            ? s.ratio
              ? ratio(point, s.key)
              : s.price
              ? point.price ?? null
              : amount(point, s.key, unit)
            : null
        ]))
      });
    }
  }

  const unavailable = !values.some(row => spec.series.some(s => row[s.key] != null));
  const hasOtherCurrency = points.some(p => spec.series.some(s => !s.ratio && !s.price && p.metrics[s.key]?.currency && p.metrics[s.key].currency !== "KRW"));

  function renderDot(props: { cx?: number; cy?: number; payload?: ChartRow }, color: string, radius: number) {
    return <circle cx={props.cx} cy={props.cy} r={radius} fill={color} onClick={event => { event.stopPropagation(); if (props.payload?.receipt) onSelect(props.payload.receipt); }} />;
  }

  function renderChart(large = false) {
    if (unavailable) {
      return <div className="visual-empty">{hasOtherCurrency ? "원화 외 통화는 원문 계정에서 확인해주세요." : "이 기간에 제공된 데이터가 없습니다."}</div>;
    }

    const hasRatioAxis = spec.series.some(s => s.ratio);
    const hasPriceAxis = spec.series.some(s => s.price);
    const rightAxisType = hasPriceAxis ? "price" : hasRatioAxis ? "ratio" : null;

    return <div className="metric-chart" aria-label={`${spec.title} 추이 그래프`}>
      <div className="chart-unit-label">
        <span>{isPrice ? "(원)" : isRatio ? "(%)" : `(${unit}원)`}</span>
        {rightAxisType === "price" && <span>(주가: 원)</span>}
        {rightAxisType === "ratio" && <span>(비율: %)</span>}
      </div>
      <ResponsiveContainer width="100%" height={large ? 430 : 225}>
        <ComposedChart
          data={values}
          syncId="financial-visuals"
          barGap={1}
          barCategoryGap="18%"
          margin={{ top: 8, left: isPrice ? 10 : -16, right: rightAxisType ? 10 : 2, bottom: 0 }}
          onClick={state => {
            const row = values.find(r => r.label === state.activeLabel) || (state.activeIndex != null ? values[Number(state.activeIndex)] : undefined);
            if (row?.receipt) onSelect(row.receipt);
          }}
        >
          <CartesianGrid vertical={false} stroke="#e6e9ef" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={14} tick={{ fontSize: 10, fill: "#8792a6" }} />
          <YAxis
            axisLine={false}
            tickLine={false}
            width={isPrice ? 65 : 58}
            tick={{ fontSize: 10, fill: "#8792a6" }}
            tickFormatter={v => isRatio ? `${number(v)}%` : Number(v).toLocaleString("ko-KR", { notation: "compact" })}
          />
          {rightAxisType === "ratio" && (
            <YAxis
              yAxisId="ratio"
              orientation="right"
              axisLine={false}
              tickLine={false}
              width={42}
              tick={{ fontSize: 10, fill: "#ae9253" }}
              tickFormatter={v => `${number(v)}%`}
            />
          )}
          {rightAxisType === "price" && (
            <YAxis
              yAxisId="price"
              orientation="right"
              axisLine={false}
              tickLine={false}
              width={65}
              tick={{ fontSize: 10, fill: "#546494" }}
              tickFormatter={v => Number(v).toLocaleString("ko-KR", { notation: "compact" })}
            />
          )}
          <Tooltip
            contentStyle={{ border: "1px solid #e4e6ef", borderRadius: 8, fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.06)" }}
            labelFormatter={(label, payload) => payload[0]?.payload.period || label}
            formatter={(v, key, item) => {
              const s = spec.series.find(s => s.key === key);
              const numVal = v == null ? null : Number(v);
              const unitStr = s?.multiple ? "배" : s?.ratio ? "%" : s?.price ? "원" : `${unit}원`;
              const formatted = s?.price ? `${number(numVal, 0)}${unitStr}` : `${number(numVal)}${unitStr}`;

              // YoY calculation for tooltip
              const curIndex = values.findIndex(r => r.label === item.payload?.label);
              let yoyStr = "";
              if (curIndex >= 4) {
                const prevRow = values[curIndex - 4];
                const prevV = prevRow?.[String(key)];
                if (numVal != null && prevV != null && typeof prevV === "number" && prevV !== 0) {
                  const yoy = ((numVal - prevV) / Math.abs(prevV)) * 100;
                  yoyStr = ` (YoY ${yoy >= 0 ? "+" : ""}${number(yoy)}%)`;
                }
              }
              return [`${formatted}${yoyStr}`, s?.label || key];
            }}
          />
          <ReferenceLine y={0} stroke="#cdd4df" />
          {selected && <ReferenceLine x={chartLabel(selected)} stroke="#9f9de8" strokeDasharray="3 4" />}
          {spec.series
            .filter(s => !hidden.includes(s.key))
            .map(s => {
              const axisId = s.price ? "price" : s.ratio ? (isRatio ? 0 : "ratio") : 0;
              return s.line ? (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  yAxisId={axisId}
                  stroke={s.color}
                  strokeWidth={2}
                  type="linear"
                  dot={props => renderDot(props, s.color, points.length < 24 ? 2 : 0)}
                  activeDot={props => renderDot(props, s.color, 4)}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  yAxisId={axisId}
                  fill={s.color}
                  stackId={spec.stacked ? "total" : undefined}
                  maxBarSize={24}
                  radius={[2, 2, 0, 0]}
                  isAnimationActive={false}
                  onClick={(_, index, event) => {
                    event.stopPropagation();
                    const receipt = values[index]?.receipt;
                    if (receipt) onSelect(receipt);
                  }}
                />
              );
            })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>;
  }

  function renderTable() {
    return <div className="table-scroll visual-data-table">
      <table aria-label={`${spec.title} 숫자 표`}>
        <thead>
          <tr>
            <th>기간</th>
            {spec.series.map(s => (
              <th key={s.key}>{s.label} ({s.multiple ? "배" : s.ratio ? "%" : s.price ? "원" : `${unit}원`})</th>
            ))}
            <th>출처</th>
          </tr>
        </thead>
        <tbody>
          {points.toReversed().map(p => (
            <tr key={p.receipt} className={p.receipt === selected?.receipt ? "selected-period-row" : ""}>
              <td><button onClick={() => onSelect(p.receipt)}>{p.label}</button></td>
              {spec.series.map(s => {
                const cellVal = s.ratio ? ratio(p, s.key) : s.price ? p.price ?? null : amount(p, s.key, unit);
                return (
                  <td key={s.key}>
                    {s.price ? number(cellVal, 0) : number(cellVal)}
                    {!s.ratio && !s.price && p.metrics[s.key]?.derived && <small className="derived-cell">계산값</small>}
                  </td>
                );
              })}
              <td><a href={p.url} target="_blank" rel="noreferrer">DART ↗</a></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>;
  }

  const unitBadge = isPrice ? "원" : isRatio ? "%" : `${unit}원`;

  return <section className="metric-visual" aria-labelledby={`visual-${spec.id}`}>
    <header className="metric-visual-heading">
      <div>
        <h2 id={`visual-${spec.id}`}>{spec.title}</h2>
        <p>{spec.description}</p>
      </div>
      <button className="icon-button" aria-label={`${spec.title} 차트 확대`} onClick={() => setExpanded(true)}>
        <Maximize2 size={15} />
      </button>
    </header>
    <div className="metric-visual-value">
      <strong>
        {isPrice ? number(value, 0) : number(value)}
        <small>{value == null ? "" : unitBadge}</small>
      </strong>
      <span>{primarySeries?.label || "기준 지표"} · {selected?.label || "자료 없음"}</span>
    </div>
    <div className={`metric-yoy ${change == null ? "unknown" : change >= 0 ? "up" : "down"}`}>
      {change != null && (change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />)}
      {change == null ? "전년 동기 비교 자료 없음" : `전년 동기 ${change >= 0 ? "+" : ""}${number(change)}%`}
      {selected?.metrics[spec.primary]?.derived && <em>계산값</em>}
    </div>
    {renderChart()}
    <div className="metric-legend">
      {spec.series.map(s => (
        <button
          key={s.key}
          aria-label={`${spec.title} ${s.label} 표시`}
          aria-pressed={!hidden.includes(s.key)}
          className={hidden.includes(s.key) ? "hidden-series" : ""}
          onClick={() => setHidden(v => v.includes(s.key) ? v.filter(k => k !== s.key) : [...v, s.key])}
        >
          <i style={{ background: s.color }} />
          {s.label}
          {s.ratio && !isRatio && " (우)"}
          {s.price && !isPrice && " (우)"}
        </button>
      ))}
    </div>
    <footer className="metric-visual-footer">
      <button aria-label={`${spec.title} 숫자 표 ${table ? "접기" : "보기"}`} aria-expanded={table} onClick={() => setTable(v => !v)}>
        <Table2 size={13} />숫자 표
      </button>
      {selected && <a href={selected.url} target="_blank" rel="noreferrer">DART 원문 ↗</a>}
    </footer>
    {table && renderTable()}
    {expanded && (
      <ExpandedChart title={spec.title} onClose={() => setExpanded(false)}>
        <p className="expanded-note">{spec.description} · 막대 또는 점을 클릭하면 기준 기간이 바뀝니다.</p>
        {renderChart(true)}
        {renderTable()}
      </ExpandedChart>
    )}
  </section>;
}

function ExpandedChart({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);
  return <dialog ref={ref} className="chart-expanded" aria-label={`${title} 차트 확대`} onCancel={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="chart-expanded-content">
      <header>
        <h2>{title}</h2>
        <button className="icon-button" aria-label="확대 차트 닫기" onClick={onClose}><X size={19} /></button>
      </header>
      {children}
    </div>
  </dialog>;
}

export function OrderVisual({ table }: { table: Orders["tables"][number] }) {
  const [showTable, setShowTable] = useState(false);
  const rows = table.rows.filter(row => !row.is_total);
  const graphRows = rows.length ? rows : table.summary ? [table.summary] : [];
  const divisor = table.currency === "KRW" ? 100_000_000 : 1;
  const unit = table.currency === "KRW" ? "억원" : table.currency || "단위 미확인";
  const series = [
    { key: "total", label: "수주총액", color: "#9f9de8" },
    { key: "delivered", label: "기납품액", color: "#8ea7ea" },
    { key: "backlog", label: "수주잔고", color: "#79bfa2" }
  ];
  const values: ChartRow[] = graphRows.map(row => ({
    label: row.label,
    ...Object.fromEntries(series.map(s => {
      const v = row[s.key as "total" | "delivered" | "backlog"];
      return [s.key, v == null ? null : Number(v) / divisor];
    }))
  }));
  const valid = Boolean(table.currency) && values.some(row => series.some(s => row[s.key] != null));

  return <div className="order-visual">
    {valid ? (
      <div className="order-chart-scroll">
        <div className="order-chart" style={{ height: Math.max(230, values.length * 64 + 55) }} aria-label="품목별 수주총액 기납품액 수주잔고 그래프">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={values} layout="vertical" margin={{ left: 0, right: 24, top: 10, bottom: 10 }}>
              <CartesianGrid horizontal={false} stroke="#e6e9ef" />
              <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "#8792a6" }} tickFormatter={v => Number(v).toLocaleString("ko-KR", { notation: "compact" })} />
              <YAxis type="category" dataKey="label" width={125} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "#65718a" }} tickFormatter={v => String(v).length > 14 ? `${String(v).slice(0, 13)}…` : String(v)} />
              <Tooltip contentStyle={{ border: "1px solid #e4e6ef", borderRadius: 8, fontSize: 12 }} formatter={(v, key) => [`${number(v == null ? null : Number(v))}${unit}`, series.find(s => s.key === key)?.label || key]} />
              {series.map(s => <Bar key={s.key} dataKey={s.key} fill={s.color} maxBarSize={13} radius={[0, 3, 3, 0]} isAnimationActive={false} />)}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    ) : (
      <div className="visual-empty">금액 또는 통화가 확인되지 않아 그래프를 표시할 수 없습니다.</div>
    )}
    <div className="order-legend">
      {series.map(s => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
      <small>단위: {unit}</small>
    </div>
    {table.status === "review" && <p className="order-review-note">검토가 필요한 원문 추출값입니다. 아래 표와 DART 원문을 함께 확인해주세요.</p>}
    <button className="order-table-toggle" aria-expanded={showTable} onClick={() => setShowTable(v => !v)}>
      <Table2 size={14} />원문 수주 표 {showTable ? "접기" : "보기"}
    </button>
    {showTable && (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>품목·사업 구분</th>
              {series.map(s => <th key={s.key}>{s.label} ({unit})</th>)}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i} className={row.is_total ? "total-row" : ""}>
                <td>{row.label}</td>
                {series.map(s => <td key={s.key}>{number(row[s.key as "total" | "delivered" | "backlog"] == null ? null : Number(row[s.key as "total" | "delivered" | "backlog"]) / divisor)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>;
}
