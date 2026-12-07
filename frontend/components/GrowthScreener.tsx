"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Flame, Layers, RefreshCw, Search, TrendingUp, X } from "lucide-react";
import type { GrowthCompany, ScreenerResult } from "@/lib/types";

export default function GrowthScreenerView({
  onClose,
  onSelectCompany,
}: {
  onClose: () => void;
  onSelectCompany: (corpCode: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"qoq" | "yoy">("qoq");
  const [basis, setBasis] = useState<"CFS" | "OFS">("CFS");
  const [market, setMarket] = useState<string>("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"consecutive" | "op_growth" | "rev_growth" | "revenue" | "op">("consecutive");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ScreenerResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    ref.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/screener/consecutive-growth?mode=${mode}&basis=${basis}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) throw new Error("스크리너 데이터를 불러오지 못했습니다.");
        return res.json();
      })
      .then((json: ScreenerResult) => {
        if (!controller.signal.aborted) {
          setData(json);
          setError("");
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err.message || "오류가 발생했습니다.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [mode, basis]);

  // Client-side filtering & sorting
  const filteredList = useMemo(() => {
    if (!data?.items) return [];
    let list = [...data.items];

    if (market) {
      const target = market === "Y" ? "KOSPI" : "KOSDAQ";
      list = list.filter((item) => item.market === target);
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (item) => item.name.toLowerCase().includes(q) || item.stock_code.includes(q)
      );
    }

    list.sort((a, b) => {
      if (sortBy === "consecutive") {
        if (b.consecutive_quarters !== a.consecutive_quarters) {
          return b.consecutive_quarters - a.consecutive_quarters;
        }
        return (b.op_growth ?? 0) - (a.op_growth ?? 0);
      }
      if (sortBy === "op_growth") {
        return (b.op_growth ?? -9999) - (a.op_growth ?? -9999);
      }
      if (sortBy === "rev_growth") {
        return (b.revenue_growth ?? -9999) - (a.revenue_growth ?? -9999);
      }
      if (sortBy === "revenue") {
        return Number(b.recent_revenue) - Number(a.recent_revenue);
      }
      if (sortBy === "op") {
        return Number(b.recent_operating_profit) - Number(a.recent_operating_profit);
      }
      return 0;
    });

    return list;
  }, [data, market, search, sortBy]);

  // Statistics
  const stats = useMemo(() => {
    if (!filteredList.length) return null;
    const opGrowths = filteredList.map((i) => i.op_growth).filter((v): v is number => v != null);
    const revGrowths = filteredList.map((i) => i.revenue_growth).filter((v): v is number => v != null);
    const avgOpGrowth = opGrowths.length ? opGrowths.reduce((a, b) => a + b, 0) / opGrowths.length : 0;
    const avgRevGrowth = revGrowths.length ? revGrowths.reduce((a, b) => a + b, 0) / revGrowths.length : 0;
    const maxConsecutive = Math.max(...filteredList.map((i) => i.consecutive_quarters));
    const topCompany = filteredList.find((i) => i.consecutive_quarters === maxConsecutive);

    return {
      count: filteredList.length,
      avgOpGrowth: avgOpGrowth.toFixed(1),
      avgRevGrowth: avgRevGrowth.toFixed(1),
      maxConsecutive,
      topCompany: topCompany ? `${topCompany.name} (${maxConsecutive}분기)` : "—",
    };
  }, [filteredList]);

  function formatMoneyEok(amountStr: string) {
    const num = Number(amountStr);
    if (!Number.isFinite(num)) return "—";
    const eok = Math.round(num / 100_000_000);
    return `${eok.toLocaleString("ko-KR")}억`;
  }

  function handleSelect(corpCode: string) {
    onSelectCompany(corpCode);
    onClose();
  }

  return (
    <dialog
      ref={ref}
      className="screener-modal"
      aria-labelledby="screener-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="screener-content">
        <header className="screener-header">
          <div>
            <div className="screener-eyebrow">
              <Flame size={14} className="flame-icon" />
              EARNINGS MOMENTUM SCREENER
            </div>
            <h2 id="screener-title">매출 & 영업이익 3분기 연속 증가 기업</h2>
            <p>
              매출액과 영업이익이 동시에 3분기 이상 지속 성장한 모멘텀 기업 발굴 리스트
            </p>
          </div>
          <button className="icon-button" aria-label="스크리너 닫기" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        {/* Filter Toolbar */}
        <div className="screener-toolbar">
          <div className="filter-group">
            <span className="filter-label">비교 기준:</span>
            <div className="segment">
              <button
                className={mode === "qoq" ? "active" : ""}
                onClick={() => setMode("qoq")}
              >
                전분기 대비 (QoQ)
              </button>
              <button
                className={mode === "yoy" ? "active" : ""}
                onClick={() => setMode("yoy")}
              >
                전년동기 대비 (YoY)
              </button>
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-label">회계 기준:</span>
            <div className="segment">
              <button
                className={basis === "CFS" ? "active" : ""}
                onClick={() => setBasis("CFS")}
              >
                연결 (CFS)
              </button>
              <button
                className={basis === "OFS" ? "active" : ""}
                onClick={() => setBasis("OFS")}
              >
                별도 (OFS)
              </button>
            </div>
          </div>

          <div className="filter-group">
            <span className="filter-label">시장:</span>
            <div className="market-chips">
              <button
                className={market === "" ? "active" : ""}
                onClick={() => setMarket("")}
              >
                전체
              </button>
              <button
                className={market === "Y" ? "active" : ""}
                onClick={() => setMarket("Y")}
              >
                코스피
              </button>
              <button
                className={market === "K" ? "active" : ""}
                onClick={() => setMarket("K")}
              >
                코스닥
              </button>
            </div>
          </div>

          <div className="screener-search">
            <Search size={15} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="기업명, 종목코드 검색"
              aria-label="스크리너 기업 검색"
            />
            {search && (
              <button onClick={() => setSearch("")} aria-label="검색어 지우기">
                <X size={13} />
              </button>
            )}
          </div>

          <div className="filter-group sort-group">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              aria-label="정렬 기준"
            >
              <option value="consecutive">연속 증가 분기순</option>
              <option value="op_growth">영업이익 증가율 높은순</option>
              <option value="rev_growth">매출액 증가율 높은순</option>
              <option value="op">최근 영업이익 큰순</option>
              <option value="revenue">최근 매출액 큰순</option>
            </select>
          </div>
        </div>

        {/* Stats Summary Bar */}
        {stats && (
          <div className="screener-stats-bar">
            <div className="stat-card">
              <span>발굴 기업</span>
              <strong>
                {stats.count}
                <small>개사</small>
              </strong>
            </div>
            <div className="stat-card">
              <span>평균 영업익 증가율</span>
              <strong className="text-up">
                +{stats.avgOpGrowth}
                <small>%</small>
              </strong>
            </div>
            <div className="stat-card">
              <span>평균 매출 증가율</span>
              <strong className="text-up">
                +{stats.avgRevGrowth}
                <small>%</small>
              </strong>
            </div>
            <div className="stat-card">
              <span>최다 연속 성장 기업</span>
              <strong className="top-company-text" title={stats.topCompany}>
                {stats.topCompany}
              </strong>
            </div>
          </div>
        )}

        {error && <div className="notice error-notice">{error}</div>}

        {/* Table or Empty State */}
        {loading ? (
          <div className="screener-loading">
            <RefreshCw size={24} className="spinning" />
            <p>2,600여 개 기업의 실적 시계열을 분석하고 있습니다…</p>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="empty">
            <p>조건을 만족하는 실적 연속 증가 기업이 없습니다.</p>
          </div>
        ) : (
          <div className="screener-table-wrap">
            <table className="screener-table">
              <thead>
                <tr>
                  <th style={{ width: "45px", textAlign: "center" }}>#</th>
                  <th>기업명</th>
                  <th style={{ width: "80px", textAlign: "center" }}>기준분기</th>
                  <th style={{ width: "105px", textAlign: "center" }}>연속 성장</th>
                  <th style={{ textAlign: "right" }}>최근 분기 매출</th>
                  <th style={{ textAlign: "right" }}>매출 증가율</th>
                  <th style={{ textAlign: "right" }}>최근 분기 영업익</th>
                  <th style={{ textAlign: "right" }}>영업익 증가율</th>
                  <th style={{ width: "180px" }}>실적 흐름 (최근 분기)</th>
                  <th style={{ width: "85px", textAlign: "center" }}>분석</th>
                </tr>
              </thead>
              <tbody>
                {filteredList.map((item, idx) => {
                  const revUp = item.revenue_growth != null && item.revenue_growth >= 0;
                  const opUp = item.op_growth != null && item.op_growth >= 0;

                  return (
                    <tr
                      key={item.corp_code}
                      onClick={() => handleSelect(item.corp_code)}
                      className="screener-row"
                    >
                      <td style={{ textAlign: "center", color: "#8d96ab" }}>{idx + 1}</td>
                      <td>
                        <div className="screener-company-cell">
                          <strong>{item.name}</strong>
                          <div className="screener-company-meta">
                            <span className="stock-code">{item.stock_code}</span>
                            <span className="market-tag">{item.market}</span>
                            {item.basis === "OFS" && <span className="basis-tag">별도</span>}
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: "center", fontSize: "11px", color: "#69768e" }}>
                        {item.base_quarter}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <span
                          className={`consecutive-badge ${
                            item.consecutive_quarters >= 5
                              ? "fire"
                              : item.consecutive_quarters >= 4
                              ? "high"
                              : "normal"
                          }`}
                        >
                          <Flame size={12} />
                          {item.consecutive_quarters}분기 연속
                        </span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }}>
                        {formatMoneyEok(item.recent_revenue)}
                      </td>
                      <td
                        style={{ textAlign: "right" }}
                        className={revUp ? "growth-up" : "growth-down"}
                      >
                        {item.revenue_growth != null ? (
                          <span className="growth-val">
                            {revUp ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                            {revUp ? "+" : ""}
                            {item.revenue_growth}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }}>
                        {formatMoneyEok(item.recent_operating_profit)}
                      </td>
                      <td
                        style={{ textAlign: "right" }}
                        className={opUp ? "growth-up" : "growth-down"}
                      >
                        {item.op_growth != null ? (
                          <span className="growth-val">
                            {opUp ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                            {opUp ? "+" : ""}
                            {item.op_growth}%
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {/* Mini Sparkline / History bar visualization */}
                        <div className="screener-history-cell">
                          {item.history.map((h, hIdx) => {
                            const revVal = Number(h.revenue);
                            const opVal = Number(h.operating_profit);
                            return (
                              <div
                                key={h.label}
                                className="history-bar-item"
                                title={`${h.label}\n매출: ${formatMoneyEok(h.revenue)}\n영업익: ${formatMoneyEok(h.operating_profit)}`}
                              >
                                <span className="history-quarter-label">
                                  {h.label.replace("20", "").replace(" ", "")}
                                </span>
                                <div className="history-bar-track">
                                  <div
                                    className="history-bar-fill op-fill"
                                    style={{
                                      height: `${Math.min(100, Math.max(15, (hIdx + 1) * 20))}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td style={{ textAlign: "center" }}>
                        <button
                          className="screener-view-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelect(item.corp_code);
                          }}
                        >
                          차트 <ChevronRight size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <footer className="screener-footer">
          <div>
            <span>기준: 최근 4분기 이상 연속 재무공시가 등록된 상장사 전수 분석</span>
            <span className="bullet">·</span>
            <span>
              {mode === "qoq"
                ? "직전 분기 대비(QoQ) 매출액과 영업이익이 동시에 연속 증가한 기업"
                : "전년 동기 대비(YoY) 매출액과 영업이익이 동시에 연속 증가한 기업"}
            </span>
          </div>
          <button className="primary-button-sm" onClick={onClose}>
            닫기
          </button>
        </footer>
      </div>
    </dialog>
  );
}
