"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, BarChart3, Building2, ChevronLeft, ChevronRight, CircleDollarSign, CircleHelp,
  Clock3, Coins, Database, FileText, Flame, Percent, RefreshCw, Search, TrendingUp, Wallet } from "lucide-react";
import type { Company, Detail, Point, Status } from "@/lib/types";
import CollectionProgressView from "@/components/CollectionProgress";
import GrowthScreenerView from "@/components/GrowthScreener";
import { FinancialGrid, OrderVisual, type ChartUnit } from "@/components/FinancialVisuals";
import "./financial.css";

const labels: Record<string, string> = {
  revenue: "매출액", cost_of_sales: "매출원가", gross_profit: "매출총이익",
  sga: "판매비와관리비", operating_profit: "영업이익", net_profit: "당기순이익",
  assets: "자산총계", liabilities: "부채총계", equity: "자본총계",
  current_assets: "유동자산", current_liabilities: "유동부채", noncurrent_liabilities: "비유동부채",
  cash: "현금 및 현금성자산", inventory: "재고자산", receivables: "매출채권 및 기타채권",
  short_borrowings: "단기차입금", long_borrowings: "장기차입금", current_long_debt: "유동성 장기부채",
  bonds: "사채", current_bonds: "유동성 사채", lease_current: "유동 리스부채", lease_noncurrent: "비유동 리스부채",
  operating_cashflow: "영업활동 현금흐름", investing_cashflow: "투자활동 현금흐름",
  financing_cashflow: "재무활동 현금흐름", capex: "유형자산 취득",
  fcf: "잉여현금흐름(FCF)", net_debt: "순차입금",
};
const tabs = ["기업 개요", "재무제표", "부채 분석", "투자 지표", "수주 현황", "공시 이력"];

function money(value: string | null | undefined, currency = "KRW") {
  if (value == null || value === "") return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return currency === "KRW" ? `${(numeric / 100_000_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}억`
    : `${numeric.toLocaleString("ko-KR", { maximumFractionDigits: 1 })} ${currency}`;
}

function formatMarketCap(value?: string | null) {
  if (!value) return "—";
  const trimmed = value.trim();
  if (trimmed.endsWith("원")) return trimmed;
  return `${trimmed}원`;
}

async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("데이터를 불러오지 못했습니다. 서버 실행 상태를 확인해주세요.");
  return response.json();
}

function Empty({ text }: { text: string }) {
  return <div className="empty"><Database size={24} /><p>{text}</p></div>;
}

function Source({ href }: { href?: string }) {
  return href ? <a href={href} target="_blank" rel="noreferrer" className="source">DART 원문 <ArrowUpRight size={14} /></a> : null;
}

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [total, setTotal] = useState(0);
  const [companyCode, setCompanyCode] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState("");
  const [page, setPage] = useState(1);
  const [basis, setBasis] = useState("CFS");
  const [mode, setMode] = useState("quarter");
  const [tab, setTab] = useState(0);
  const [period, setPeriod] = useState("");
  const [years, setYears] = useState("5");
  const [chartUnit, setChartUnit] = useState<ChartUnit>("억");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const [raw, setRaw] = useState<Point["raw"]>([]);
  const [progressOpen, setProgressOpen] = useState(false);
  const [screenerOpen, setScreenerOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(() => {
    read<Status>("/api/status").then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    refreshStatus();
    const openProgress = () => { if (window.location.hash === "#collection") setProgressOpen(true); };
    openProgress();
    window.addEventListener("hashchange", openProgress);
    const timer = setInterval(() => { refreshStatus(); setReload(v => v + 1); }, 60_000);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && !(event.target instanceof HTMLInputElement)) { event.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { clearInterval(timer); window.removeEventListener("keydown", onKey); window.removeEventListener("hashchange", openProgress); };
  }, [refreshStatus]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await read<{ items: Company[]; total: number }>(`/api/companies?q=${encodeURIComponent(query)}&page=${page}${market ? `&market=${market}` : ""}`, controller.signal);
        setCompanies(result.items); setTotal(result.total); setError("");
      } catch (e) { if (!controller.signal.aborted) setError((e as Error).message); }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, market, page, reload]);

  useEffect(() => {
    if (!companyCode && companies.length) setCompanyCode(companies[0].corp_code);
  }, [companyCode, companies]);

  useEffect(() => {
    if (!companyCode) { setDetail(null); return; }
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      try {
        const result = await read<Detail>(`/api/companies/${companyCode}?basis=${basis}&mode=${mode}`, controller.signal);
        if (!controller.signal.aborted) { setDetail(result); setError(""); }
      } catch (e) { if (!controller.signal.aborted) { setError((e as Error).message); setDetail(null); } }
      finally { if (!controller.signal.aborted) setLoading(false); }
    };
    load(); return () => controller.abort();
  }, [companyCode, basis, mode, reload]);

  const endYear = detail?.points.at(-1)?.year || new Date().getFullYear();
  const points = detail?.points.filter(p => years === "all" || p.year > endYear - Number(years)) || [];
  const current = points.find(p => p.receipt === period) || points.at(-1);
  const selectedReceipt = current?.receipt;

  useEffect(() => {
    setRaw([]);
    if (tab !== 1 || !selectedReceipt || !companyCode) return;
    const controller = new AbortController();
    read<{ raw: Point["raw"] }>(`/api/companies/${companyCode}/statements/${selectedReceipt}?basis=${basis}`, controller.signal)
      .then(data => { if (!controller.signal.aborted) setRaw(data.raw); })
      .catch(() => { if (!controller.signal.aborted) setRaw([]); });
    return () => controller.abort();
  }, [tab, selectedReceipt, companyCode, basis]);

  const metrics = current?.metrics || {};
  const value = (name: string) => money(metrics[name]?.value, metrics[name]?.currency);
  const ratioValue = (name: string) => current?.ratios[name] == null ? "—" : `${Number(current.ratios[name]).toFixed(1)}%`;
  const kpiNames = ["revenue", "operating_profit", "net_profit", "liabilities"];
  const company = detail?.company;
  const orderTables = detail?.orders?.tables || [];

  const consecutiveCount = (() => {
    if (points.length < 2) return 0;
    let count = 0;
    for (let i = points.length - 1; i >= 1; i--) {
      const currRev = Number(points[i].metrics["revenue"]?.value);
      const prevRev = Number(points[i - 1].metrics["revenue"]?.value);
      const currOp = Number(points[i].metrics["operating_profit"]?.value);
      const prevOp = Number(points[i - 1].metrics["operating_profit"]?.value);
      if (Number.isFinite(currRev) && Number.isFinite(prevRev) && currRev > prevRev &&
          Number.isFinite(currOp) && Number.isFinite(prevOp) && currOp > prevOp) {
        count++;
      } else {
        break;
      }
    }
    return count;
  })();

  function exportCsv() {
    const keys = Object.keys(labels);
    const lines = [["기간", "연결/별도", "접수번호", ...keys.flatMap(k => [labels[k] + " 금액", labels[k] + " 통화", labels[k] + " 계산여부"])],
      ...points.map(p => [p.label, basis, p.receipt, ...keys.flatMap(k => [p.metrics[k]?.value ?? "", p.metrics[k]?.currency ?? "", p.metrics[k]?.derived ? "계산값" : "공시값"])])];
    const csv = "\ufeff" + lines.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${company?.name || "재무정보"}-${basis}-${mode}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="/"><span className="brand-mark"><BarChart3 size={23} /></span>42<span>stock</span></a>
      <div className="sidebar-caption">한국 기업 재무정보</div>
      <div className="nav-label">기업 탐색 <span>KR</span></div>
      <div className="search-wrap"><Search size={17} /><input ref={searchRef} value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} placeholder="기업명, 종목코드" aria-label="기업 검색" /><kbd>/</kbd></div>
      <div className="market-switch">{[["", "전체"], ["Y", "코스피"], ["K", "코스닥"]].map(([key, title]) => <button key={key} className={market === key ? "active" : ""} onClick={() => { setMarket(key); setPage(1); }}>{title}</button>)}</div>
      <button className="screener-trigger-btn" onClick={() => setScreenerOpen(true)}>
        <div><Flame size={15} className="flame-icon" /><span>3분기 연속 성장 기업</span></div>
        <span className="screener-trigger-badge">발굴</span>
      </button>
      <div className="list-caption"><span>수집된 기업</span><span>{total.toLocaleString()}개</span></div>
      <div className="company-list">{companies.map(c => <button key={c.corp_code} className={`company-item ${companyCode === c.corp_code ? "selected" : ""}`} onClick={() => { setCompanyCode(c.corp_code); setPeriod(""); }}>
        <span className="company-avatar">{c.name.slice(0, 1)}</span><span><strong>{c.name}</strong><small>{c.stock_code} <span>· {c.market}</span></small></span><ChevronRight size={14} />
      </button>)}{!companies.length && <p className="list-empty">{query ? "검색 결과가 없습니다." : "공시가 수집되면 기업이 표시됩니다."}</p>}</div>
      {total > 30 && <div className="pagination"><button aria-label="이전 기업 목록" disabled={page === 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button><span>{page} / {Math.ceil(total / 30)}</span><button aria-label="다음 기업 목록" disabled={page >= Math.ceil(total / 30)} onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button></div>}
      <div className="sidebar-bottom">
        <div className="collector"><span className={`status-dot ${status?.worker_running ? "running" : ""}`} /><strong>{status?.worker_running ? "공시 수집 중" : "수집 워커 대기"}</strong><small>5분 간격 확인 · 2015년부터</small></div>
      </div>
    </aside>

    <main className="main">
      <header className="topbar"><div><Building2 size={17} /><span>기업 탐색</span><ChevronRight size={13} /><strong>{company?.name || "재무정보"}</strong></div><div className="topbar-right"><button className="screener-topbar-btn" onClick={() => setScreenerOpen(true)}><Flame size={14} className="flame-icon" />실적 성장 스크리너</button><button className="collection-open" onClick={() => setProgressOpen(true)}><Database size={15} />수집 현황<span className={status?.worker_running ? "live-indicator" : ""} /></button><span className="topbar-source">금융감독원 DART</span><button className="icon-button" aria-label="데이터 새로고침" onClick={() => { refreshStatus(); setReload(v => v + 1); }}><RefreshCw size={17} /></button></div></header>
      <div className="workspace">
        {error && <div className="notice error-notice" role="alert"><CircleHelp size={16} /><span>{error}</span><button onClick={() => setReload(v => v + 1)}>다시 시도</button></div>}
        <div className="company-heading"><div><div className="eyebrow">FINANCIAL INTELLIGENCE <span>대한민국</span></div><h1>{company?.name || "기업의 숫자를 읽다"}<span className="market-badge">{company?.market || "KOSPI · KOSDAQ"}</span>{consecutiveCount >= 3 && <span className="consecutive-pill-badge" title="매출액과 영업이익이 연속 증가 중인 기업입니다"><Flame size={12} className="flame-icon" />매출·영업익 {consecutiveCount}{mode === "quarter" ? "분기" : "개년"} 연속 성장</span>}</h1><div className="heading-meta"><span>{company?.stock_code || "기업을 검색하고 재무 흐름을 살펴보세요"}</span>{company && <><span className="separator">/</span><span>{basis === "CFS" ? "연결재무제표" : "별도재무제표"}</span></>}</div>
          {detail?.valuation && (
            <div className="company-valuation-strip">
              {detail.valuation.current_price != null && (
                <div className="val-strip-item current-price-item">
                  <span className="val-strip-label">현재가</span>
                  <strong className="val-strip-price">{detail.valuation.current_price.toLocaleString("ko-KR")}<small>원</small></strong>
                </div>
              )}
              <div className="val-strip-divider" />
              <div className="val-strip-item">
                <span className="val-strip-label">시가총액</span>
                <strong>{formatMarketCap(detail.valuation.market_cap)}</strong>
              </div>
              <div className="val-strip-divider" />
              <div className="val-strip-item">
                <span className="val-strip-label">PER</span>
                <strong>{detail.valuation.per != null ? `${detail.valuation.per}배` : "—"}</strong>
              </div>
              <div className="val-strip-divider" />
              <div className="val-strip-item">
                <span className="val-strip-label">PBR</span>
                <strong>{detail.valuation.pbr != null ? `${detail.valuation.pbr}배` : "—"}</strong>
              </div>
              {detail.valuation.dividend_yield != null && (
                <>
                  <div className="val-strip-divider" />
                  <div className="val-strip-item">
                    <span className="val-strip-label">배당수익률</span>
                    <strong className="val-dividend">{detail.valuation.dividend_yield}%</strong>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
          <button className="outline-button export" onClick={exportCsv} disabled={!points.length}><ArrowDownToLine size={16} />CSV 다운로드</button></div>
        <div className="tabs" role="tablist" aria-label="기업 정보">{tabs.map((name, index) => <button key={name} role="tab" aria-selected={tab === index} className={tab === index ? "active" : ""} onClick={() => setTab(index)}>{name}</button>)}</div>
        <div className="controls"><div className="segment"><button className={basis === "CFS" ? "active" : ""} onClick={() => { setBasis("CFS"); setPeriod(""); }}>연결</button><button className={basis === "OFS" ? "active" : ""} onClick={() => { setBasis("OFS"); setPeriod(""); }}>별도</button></div><div className="segment"><button className={mode === "quarter" ? "active" : ""} onClick={() => { setMode("quarter"); setPeriod(""); }}>분기</button><button className={mode === "annual" ? "active" : ""} onClick={() => { setMode("annual"); setPeriod(""); }}>연간</button><button className={mode === "ttm" ? "active" : ""} onClick={() => { setMode("ttm"); setPeriod(""); }}>TTM (12개월)</button></div><select aria-label="차트 조회 기간" value={years} onChange={e => setYears(e.target.value)}><option value="5">최근 5년</option><option value="10">최근 10년</option><option value="all">전체 · 2015년부터</option></select><select aria-label="차트 금액 단위" value={chartUnit} onChange={e => setChartUnit(e.target.value as ChartUnit)}><option value="억">단위: 억원</option><option value="백만">단위: 백만원</option></select>
          <div className="controls-end"><Clock3 size={14} /><span>{loading ? "불러오는 중…" : current ? `${current.end} 기준` : "공시 수집 대기"}</span><select aria-label="재무정보 기준 분기" value={current?.receipt || ""} onChange={e => setPeriod(e.target.value)} disabled={!points.length}>{points.toReversed().map(p => <option key={p.receipt} value={p.receipt}>{p.label}</option>)}</select></div></div>

        {current?.newer_pending && <div className="notice">더 최신의 공시가 있습니다. 아래 숫자는 접수번호 {current.receipt}의 재무정보입니다. 새 공시의 분석 상태는 공시 이력에서 확인해주세요.</div>}
        {!detail && !loading && <section className="panel welcome"><BarChart3 size={38} /><h2>{error ? "서버 연결이 필요합니다" : "공시 데이터 수집을 기다리고 있습니다"}</h2><p>왼쪽에서 기업을 선택하면 매출, 현금흐름, 부채와 수주 현황을 확인할 수 있습니다.</p></section>}
        {detail && <>
          {(tab === 0 || tab === 1) && <>
            {tab === 0 && detail?.valuation && (
              <div className="val-overview-grid">
                <div className="val-overview-card">
                  <div className="val-card-head"><span>시가총액</span><Coins size={15} /></div>
                  <div className="val-card-val">{formatMarketCap(detail.valuation.market_cap)}</div>
                  <div className="val-card-sub">{company?.market === "Y" ? "코스피" : "코스닥"} 상장사 · 실시간 기준</div>
                </div>
                <div className="val-overview-card">
                  <div className="val-card-head"><span>현재 주가</span><TrendingUp size={15} /></div>
                  <div className="val-card-val text-primary">{detail.valuation.current_price != null ? detail.valuation.current_price.toLocaleString("ko-KR") : "—"}<small>원</small></div>
                  <div className="val-card-sub">{detail.valuation.dividend_yield != null ? `배당수익률 ${detail.valuation.dividend_yield}%` : "실시간 시세"}</div>
                </div>
                <div className="val-overview-card">
                  <div className="val-card-head"><span>PER (주가수익비율)</span><Percent size={15} /></div>
                  <div className="val-card-val">{detail.valuation.per != null ? `${detail.valuation.per}` : "—"}<small>배</small></div>
                  <div className="val-card-sub">{detail.valuation.eps != null ? `EPS ${detail.valuation.eps.toLocaleString("ko-KR")}원` : "순이익 대비 주가 배수"}</div>
                </div>
                <div className="val-overview-card">
                  <div className="val-card-head"><span>PBR (주가순자산비율)</span><CircleDollarSign size={15} /></div>
                  <div className="val-card-val">{detail.valuation.pbr != null ? `${detail.valuation.pbr}` : "—"}<small>배</small></div>
                  <div className="val-card-sub">{detail.valuation.bps != null ? `BPS ${detail.valuation.bps.toLocaleString("ko-KR")}원` : "순자산 대비 주가 배수"}</div>
                </div>
              </div>
            )}
            <div className="kpi-grid">{kpiNames.map((name, index) => <div className="kpi-card" key={name}><div className="kpi-label">{labels[name]}{index === 3 ? <Wallet size={16} /> : <BarChart3 size={16} />}</div><div className="kpi-value">{value(name)}<small>{metrics[name]?.currency === "KRW" ? "원" : ""}</small></div><div className="kpi-foot">{name === "liabilities" ? `부채비율 ${ratioValue("debt_ratio")}` : name === "operating_profit" ? `영업이익률 ${ratioValue("operating_margin")}` : current?.label || "자료 없음"}{metrics[name]?.derived && <span>계산값</span>}</div></div>)}</div>
            <div className="visual-section-heading"><div><h2>기업의 재무 흐름</h2><p>지표별 차트를 비교하고, 그래프를 클릭해 기준 기간을 선택하세요.</p></div><span>{points.length}개 기간 · {basis === "CFS" ? "연결" : "별도"}</span></div>
            <FinancialGrid points={points} current={current} group={tab === 0 ? "overview" : "financial"} unit={chartUnit} onSelect={setPeriod} />
            <p className="visual-integrity-note">{mode === "quarter" ? "손익과 현금흐름은 해당 분기 금액입니다. 4분기 손익과 2~4분기 현금흐름은 누적 공시값을 차감하여 계산합니다." : mode === "ttm" ? "손익과 현금흐름은 직전 4분기 합산(TTM) 금액입니다. 계절성이 완화된 12개월 실적 추이를 보여줍니다." : "손익과 현금흐름은 사업연도 누적 금액입니다."} 빈 값은 0이 아니며, 자료가 없으면 그래프에 표시하지 않습니다. 금액은 왼쪽 축, 비율은 오른쪽 축입니다.</p>
          </>}

          {tab === 2 && <><div className="visual-section-heading"><div><h2>부채와 유동성</h2><p>부채 구성과 차입금의 변화를 함께 확인하세요.</p></div><span>부채비율 {ratioValue("debt_ratio")} · 유동비율 {ratioValue("current_ratio")}</span></div><FinancialGrid points={points} current={current} group="debt" unit={chartUnit} onSelect={setPeriod} />
            <section className="panel"><div className="panel-heading"><div><h2>부채 상세</h2><p>{current?.label || "분기말"} · {basis === "CFS" ? "연결" : "별도"} 기준</p></div><Source href={current?.url} /></div><MetricRows names={["liabilities", "current_liabilities", "noncurrent_liabilities", "short_borrowings", "long_borrowings", "current_long_debt", "bonds", "current_bonds", "lease_current", "lease_noncurrent", "cash"]} point={current} /><div className="chart-note">부채총계에는 매입채무 등도 포함됩니다. 차입금·사채 세부 항목은 자동 식별된 값만 표시하며 합계로 추정하지 않습니다.</div></section></>}

          {tab === 3 && <>
            <div className="visual-section-heading"><div><h2>밸류에이션 및 투자 지표</h2><p>ROE 듀퐁분석과 과거 PER·PBR 배수 밴드를 통한 기업가치 평가</p></div><span>{detail.valuation?.per ? `PER ${detail.valuation.per}배 · ` : ""}{detail.valuation?.pbr ? `PBR ${detail.valuation.pbr}배 · ` : ""}{detail.valuation?.market_cap ? `시총 ${formatMarketCap(detail.valuation.market_cap)}` : ""}</span></div>
            <FinancialGrid points={points} current={current} group="valuation" unit={chartUnit} onSelect={setPeriod} />
            <section className="panel">
              <div className="panel-heading"><div><h2>주가 및 시세 요약</h2><p>{company?.name} ({company?.stock_code}) 시장 데이터</p></div>{detail.valuation?.current_price && <span className="price-tag">현재가 <strong>{detail.valuation.current_price.toLocaleString("ko-KR")}원</strong></span>}</div>
              <div className="valuation-summary-grid">
                <div className="val-kpi"><span>PER</span><strong>{detail.valuation?.per ? `${detail.valuation.per}배` : "—"}</strong></div>
                <div className="val-kpi"><span>PBR</span><strong>{detail.valuation?.pbr ? `${detail.valuation.pbr}배` : "—"}</strong></div>
                <div className="val-kpi"><span>EPS</span><strong>{detail.valuation?.eps ? `${detail.valuation.eps.toLocaleString("ko-KR")}원` : "—"}</strong></div>
                <div className="val-kpi"><span>BPS</span><strong>{detail.valuation?.bps ? `${detail.valuation.bps.toLocaleString("ko-KR")}원` : "—"}</strong></div>
                <div className="val-kpi"><span>시가총액</span><strong>{formatMarketCap(detail.valuation?.market_cap)}</strong></div>
                <div className="val-kpi"><span>배당수익률</span><strong>{detail.valuation?.dividend_yield ? `${detail.valuation.dividend_yield}%` : "—"}</strong></div>
              </div>
              <div className="chart-note">시세 데이터는 네이버 증권에서 제공하는 최근 주가 및 과거 월봉 종가 기준입니다. PER/PBR 밴드는 해당 시점의 실적 및 자본총계 추정치를 바탕으로 계산됩니다.</div>
            </section>
          </>}

          {(tab === 1) && <><section className="panel"><div className="panel-heading"><div><h2>재무제표 주요 계정</h2><p>{current?.label} · 통화와 원문 계정명을 함께 표시합니다.</p></div></div><MetricRows names={Object.keys(labels)} point={current} showAccount /></section>
            <section className="panel"><div className="panel-heading"><div><h2>공시 전체 계정</h2><p>API에서 수집한 원문 계정 · 분기/누적 값을 구분합니다.</p></div></div>{raw.length ? <div className="table-scroll"><table><thead><tr><th>재무제표</th><th>계정명</th><th>당기 금액</th><th>누적 금액</th></tr></thead><tbody>{raw.map((r, i) => <tr key={i}><td>{r.sj_div}</td><td>{r.account_nm}</td><td>{money(r.thstrm_amount, r.currency)}</td><td>{money(r.thstrm_add_amount, r.currency)}</td></tr>)}</tbody></table></div> : <Empty text="선택 기간의 전체 계정을 조회 중이거나 자료가 없습니다." />}</section></>}

          {(tab === 0 || tab === 4) && <section className="panel"><div className="panel-heading"><div><h2>수주 현황 <span className="small-badge">원문 표 기준</span></h2><p>{detail.orders?.period?.end || "기준일 확인 필요"} · 최신 정기공시 기준</p></div><Source href={detail.orders?.url} /></div>
            {!orderTables.length ? <Empty text={detail.orders ? "지원하는 수주 표를 찾지 못했습니다. 미공시 여부와 다른 형식은 원문 확인이 필요합니다." : "공시 원문을 분석하면 수주정보가 표시됩니다."} /> : orderTables.map((table, i) => <div className="order-block" key={`${table.filename}-${table.table_index}`}><div className="order-caption"><strong>{table.context ? table.context.slice(-180) : `수주 표 ${i + 1}`}</strong><span className={table.status === "review" ? "review-tag" : "status-tag"}>{table.status === "review" ? "검토 필요" : "표 추출 완료"}</span></div>
              {table.summary && <div className="order-kpis">{[["수주총액", table.summary.total], ["기납품액", table.summary.delivered], ["수주잔고", table.summary.backlog]].map(([name, value]) => <div key={name || ""}><span>{name}</span><strong>{money(value, table.currency || "KRW")}<small>{table.currency === "KRW" && value ? "원" : ""}</small></strong></div>)}</div>}
              <OrderVisual table={table} /><div className="chart-note">{table.scope} · 원문 단위: {table.unit || "확인 필요"}</div></div>)}
            <div className="chart-note">사업부·자회사·통화가 다른 표는 각각 표시합니다. 차트에서 선택한 과거 분기와 수주정보의 기준일은 다를 수 있습니다.</div></section>}

          {tab === 5 && <section className="panel"><div className="panel-heading"><div><h2>공시 이력</h2><p>최근 수집 공시 · 정정 이력과 분석 상태</p></div><FileText size={19} /></div>{detail.filings.length ? <div className="table-scroll"><table><thead><tr><th>접수일</th><th>보고서</th><th>원문</th><th>분석 상태</th></tr></thead><tbody>{detail.filings.map(f => <tr key={f.receipt}><td className="nowrap">{f.date}</td><td><a href={f.url} target="_blank" rel="noreferrer">{f.title} <ArrowUpRight size={12} /></a><small className="receipt-number">{f.receipt}{f.remarks && ` · 비고 ${f.remarks}`}</small></td><td>{f.downloaded ? "보관 완료" : "대기"}</td><td>{f.period?.status === "review" ? <span title={f.period.reason}>검토 필요</span> : f.jobs.length ? f.jobs.map((j, i) => <small className="job-state" title={j.error || ""} key={i}>{j.basis || "원문"}: {j.state === "retry" ? "재시도 대기" : j.state === "superseded" ? "정정본 참조" : j.state === "unavailable" ? "미제공" : j.state === "review" ? "검토 필요" : "분석 대기"}</small>) : f.regular ? "분석 완료" : "목록·원문 보관"}</td></tr>)}</tbody></table></div> : <Empty text="아직 수집된 공시가 없습니다." />}</section>}
          {current && current.issues.length > 0 && <details className="issues"><summary>데이터 확인 사항 {current.issues.length}건</summary><ul>{current.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul></details>}
        </>}
        <footer className="page-footer"><div><span className="footer-mark">42stock</span><span>공시의 숫자, 이해하기 쉽게.</span></div><span>출처: 금융감독원 전자공시시스템 · 빈 값은 0을 뜻하지 않습니다.</span></footer>
        <details className="collection-details"><summary><Database size={14} />데이터 수집 상태</summary><div className="collection-grid"><span>기업 <strong>{status?.companies.toLocaleString() || "0"}개</strong></span><span>공시 <strong>{status?.filings.toLocaleString() || "0"}건</strong></span><span>재무제표 <strong>{status?.statements.toLocaleString() || "0"}건</strong></span><span>오늘 호출 <strong>{status?.quota?.count.toLocaleString() || "0"} / {status?.daily_budget.toLocaleString() || "18,000"}</strong></span><span>분석 대기 <strong>{(status?.jobs.pending || 0) + (status?.jobs.retry || 0)}건</strong></span><span>검토 필요 <strong>{status?.jobs.review || 0}건</strong></span><span>최근 공시 확인 <strong>{status?.last_poll ? new Date(`${status.last_poll}Z`).toLocaleString("ko-KR") : "대기"}</strong></span><span>과거 수집 <strong>{Object.entries(status?.backfill || {}).map(([m, v]) => `${m === "Y" ? "코스피" : "코스닥"}: ${v.done ? "완료" : `${v.end}부터 과거 방향`}`).join(" / ") || "대기"}</strong></span></div></details>
      </div>
    </main>
    {progressOpen && <CollectionProgressView onClose={() => { setProgressOpen(false); if (window.location.hash === "#collection") window.history.replaceState(null, "", window.location.pathname + window.location.search); }} />}
    {screenerOpen && <GrowthScreenerView onClose={() => setScreenerOpen(false)} onSelectCompany={(corpCode) => { setCompanyCode(corpCode); setPeriod(""); setScreenerOpen(false); }} />}
  </div>;
}

function MetricRows({ names, point, showAccount = false }: { names: string[]; point?: Point; showAccount?: boolean }) {
  return <div className="metric-rows">{names.map(name => { const metric = point?.metrics[name]; return <div key={name} className="metric-row"><div><span>{labels[name]}</span>{showAccount && metric && <small>{metric.account}</small>}</div><strong>{money(metric?.value, metric?.currency)}{metric?.currency === "KRW" && metric.value !== null ? <small>원</small> : null}{metric?.derived && <em title="공시의 누적금액을 차감해 계산">계산값</em>}</strong></div>; })}</div>;
}
