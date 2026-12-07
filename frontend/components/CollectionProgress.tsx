"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, CheckCircle2, Clock3, Database, RefreshCw, X } from "lucide-react";
import type { CollectionJob, CollectionProgress } from "@/lib/types";

const phases: Record<string, string> = { active: "수집 중", idle: "다음 작업 대기", stopped: "수집 워커 중지",
  quota_wait: "오늘 호출 한도 도달", needs_key: "인증키 설정 필요" };
const kinds: Record<string, string> = { live: "신규 공시 확인", history: "과거 공시 탐색", document: "원문 다운로드", financial: "재무제표 분석" };
const states: Record<string, string> = { done: "완료", unavailable: "미제공", superseded: "정정본 참조", retry: "재시도 대기", review: "검토 필요" };
function formatTime(value: string | null | undefined) {
  return value ? new Date(`${value}Z`).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "아직 없음";
}
function jobName(job: CollectionJob) {
  if (job.company) return `${job.company} · ${job.title}${job.basis ? ` · ${job.basis === "CFS" ? "연결" : "별도"}` : ""}`;
  return `${job.market === "Y" ? "코스피" : "코스닥"} · ${job.start || ""} ~ ${job.end || ""} · ${job.page || 1}페이지`;
}

export default function CollectionProgressView({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<CollectionProgress | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    ref.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    async function load() {
      if (fetching) return;
      fetching = true;
      try {
        const response = await fetch("/api/progress", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const snapshot = await response.json();
        if (!controller.signal.aborted) { setData(snapshot); setError(""); }
      } catch { if (!controller.signal.aborted) setError("수집 현황에 연결할 수 없습니다. 마지막으로 조회한 값이 있다면 아래에 유지됩니다."); }
      finally { fetching = false; }
    }
    load();
    const timer = setInterval(load, 5_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [refresh]);
  const counts = (kind: string[], state: string[]) => (data?.queue || []).filter(r => kind.includes(r.kind) && state.includes(r.state)).reduce((total, r) => total + r.count, 0);
  const knownPercent = data?.filings ? Math.min(100, data.downloaded / data.filings * 100) : 0;
  const quotaPercent = data ? Math.min(100, (data.quota?.count || 0) / data.daily_budget * 100) : 0;
  return <dialog ref={ref} className="collection-modal" aria-labelledby="collection-title" onCancel={onClose}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="progress-content">
      <header className="progress-header"><div><div className="progress-eyebrow"><Activity size={14} />LIVE COLLECTION</div><h2 id="collection-title">데이터 수집 현황</h2><p>5초마다 자동 갱신 · 신규 공시는 5분마다 확인</p></div><button className="icon-button" aria-label="수집 현황 닫기" onClick={onClose}><X size={20} /></button></header>
      <div className="progress-toolbar"><span className={`progress-state ${data?.worker_running ? "online" : "offline"}`}><i />{data ? phases[data.phase] || "상태 확인 중" : "연결 중…"}</span><span className="progress-updated">{data ? `${formatTime(data.as_of)} 조회` : ""}</span><button className="progress-refresh" onClick={() => setRefresh(v => v + 1)}><RefreshCw size={14} />새로고침</button></div>
      {error && <div className="notice error-notice" role="alert">{error}</div>}
      {!data && !error && <div className="empty"><Database size={25} />수집 현황을 조회하고 있습니다.</div>}
      {data && <>
        {data.phase === "stopped" && <div className="notice">현재 수집 워커가 실행되지 않고 있습니다. 아래 숫자는 저장된 누적 현황이며, 수집을 재개하면 이어서 처리됩니다.</div>}
        {data.phase === "quota_wait" && <div className="notice">오늘의 API 호출 예산을 사용했습니다. 한국 시간 자정 이후 수집을 재개합니다.</div>}
        <div className="progress-stats">{[["발견한 기업", data.companies, "개"], ["발견한 공시", data.filings, "건"], ["원문 보관 완료", data.downloaded, "건"], ["재무제표 저장", data.statements, "건"]].map(([label, value, unit]) => <div key={label}><span>{label}</span><strong>{Number(value).toLocaleString()}<small>{unit}</small></strong></div>)}</div>
        <p className="progress-caption">재무정보가 저장된 공시 {data.financial_reports.toLocaleString()}건 · 재무제표는 연결·별도를 각각 집계합니다.</p>
        <section className="progress-current"><div className="progress-section-title"><h3>현재 작업</h3><span>{data.current && data.worker_running ? kinds[data.current.kind] : "대기"}</span></div>
          {data.current && data.worker_running ? <><strong>{jobName(data.current)}</strong><div><span>시작 {formatTime(data.current.at)}</span>{data.current.url && <a href={data.current.url} target="_blank" rel="noreferrer">DART 원문 <ArrowUpRight size={13} /></a>}</div></> : <p>{data.worker_running ? "다음 공시 또는 재시도 작업을 기다리고 있습니다." : "지금 처리 중인 작업이 없습니다."}</p>}
        </section>
        <section className="progress-section"><div className="progress-section-title"><h3>원문 다운로드 진행</h3><strong>{data.downloaded.toLocaleString()} / {data.filings.toLocaleString()}건 <span>({knownPercent.toFixed(1)}%)</span></strong></div>
          <div className="progress-bar" role="progressbar" aria-label="발견한 공시 원문 다운로드" aria-valuemin={0} aria-valuemax={data.filings || 1} aria-valuenow={data.downloaded}><div style={{ width: `${knownPercent}%` }} /></div><p>현재까지 발견한 공시를 기준으로 한 진행률입니다. 과거 공시를 더 찾으면 전체 건수가 늘어납니다.</p>
        </section>
        <section className="progress-section"><div className="progress-section-title"><h3>작업별 처리 현황</h3><span>대기 {(data.jobs.pending || 0).toLocaleString()} · 재시도 {(data.jobs.retry || 0).toLocaleString()} · 검토 {(data.jobs.review || 0).toLocaleString()}</span></div>
          <div className="table-scroll"><table className="progress-table"><thead><tr><th>작업</th><th>완료</th><th>대기</th><th>재시도</th><th>검토</th></tr></thead><tbody>{[["공시 목록 확인", ["live", "history"]], ["원문 다운로드", ["document"]], ["재무제표 분석", ["financial"]]].map(([label, kind]) => <tr key={String(label)}><td>{String(label)}</td>{["done", "pending", "retry", "review"].map(state => <td key={state}>{counts(kind as string[], [state]).toLocaleString()}</td>)}</tr>)}</tbody></table></div>
          <p>재무정보 미제공 {counts(["financial"], ["unavailable"])}건 · 정정본 참조 {counts(["financial"], ["superseded"])}건은 완료와 구분합니다.</p>
        </section>
        <section className="progress-section"><div className="progress-section-title"><h3>과거 공시 수집 위치</h3><span>최근 공시부터 2015년 방향으로</span></div>
          <div className="history-progress">{["Y", "K"].map(market => { const h = data.history[market]; return <div className="history-card" key={market}><div><strong>{market === "Y" ? "코스피" : "코스닥"}</strong><span>{h?.done ? "검색 완료" : h ? "검색 중" : "시작 대기"}</span></div><p>{h?.done ? "2015년까지 공시 목록 검색 완료" : h ? `${h.start || "이전 구간"} ~ ${h.end}` : "아직 시작하지 않았습니다."}</p>{h && <><div className="progress-bar"><div style={{ width: `${h.search_percent}%` }} /></div><small>검색 구간 {h.completed_windows} / {h.total_windows}개 완료</small>{!h.done && <small>현재 구간 {Math.max(h.last_page_completed, h.page - 1)}페이지 완료{h.total_pages ? ` / 총 ${h.total_pages}페이지` : " · 전체 페이지 확인 중"}</small>}</>}</div>; })}</div>
          <p>검색 구간 진행률과 재무 분석 완료율은 다릅니다. 전체 공시 건수를 탐색 중이므로 전체 수집률과 완료 예정 시간은 아직 확정할 수 없습니다.</p>
        </section>
        <section className="progress-section"><div className="progress-section-title"><h3>오늘 API 호출</h3><strong>{(data.quota?.count || 0).toLocaleString()} / {data.daily_budget.toLocaleString()}회</strong></div><div className="progress-bar quota-bar"><div style={{ width: `${quotaPercent}%` }} /></div><div className="progress-times"><span><Clock3 size={13} />최근 공시 확인 {formatTime(data.last_poll)}</span><span>다음 확인 {formatTime(data.next_poll)}</span><span>최근 작업 완료 {formatTime(data.last_completed)}</span></div></section>
        <section className="progress-section"><div className="progress-section-title"><h3>최근 처리한 작업</h3></div>{data.recent.length ? <ul className="progress-events">{data.recent.map((job, i) => <li key={i}><CheckCircle2 size={15} /><div><strong>{jobName(job)}</strong><small>{kinds[job.kind]} · {states[job.state] || job.state}</small></div><time>{formatTime(job.at)}</time></li>)}</ul> : <p>아직 완료한 작업이 없습니다.</p>}</section>
        {data.attention.length > 0 && <details className="progress-attention"><summary>재시도·검토 작업 보기</summary><ul className="progress-events">{data.attention.map((job, i) => <li key={i}><Clock3 size={15} /><div><strong>{jobName(job)}</strong><small>{job.error || states[job.state]} · {job.attempts}회 시도</small></div><time>{job.state === "retry" ? `${formatTime(job.at)} 재시도` : "검토 필요"}</time></li>)}</ul></details>}
      </>}
    </div>
  </dialog>;
}
