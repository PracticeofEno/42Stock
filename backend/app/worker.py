"""단일 수집 워커. 작업/재시도/과거수집 커서는 DB에 보관합니다."""
import argparse
import hashlib
import logging
import os
import re
import time
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import case, select

from .config import settings
from .dart import Dart, DartError, QuotaExceeded, document_texts
from .db import Company, Filing, Job, Session, State, Statement, enqueue, init_db, now, put_state
from .extract import parse_orders, parse_period
from .finance import extract_metrics

log = logging.getLogger("42stock.worker")


def today():
    return datetime.now(ZoneInfo("Asia/Seoul")).date()


@contextmanager
def worker_lock():
    path = settings.data_dir / "worker.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as handle:
        handle.seek(0)
        handle.write(b"0")
        handle.flush()
        handle.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise RuntimeError("이미 수집 워커가 실행 중입니다") from None
        try:
            yield
        finally:
            handle.seek(0)
            if os.name == "nt":
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle, fcntl.LOCK_UN)


def ingest(session, rows):
    for row in rows:
        if row.get("corp_cls") not in ("Y", "K") or not re.fullmatch(r"\d{14}", row["rcept_no"]):
            continue
        company = session.get(Company, row["corp_code"])
        if not company:
            company = Company(corp_code=row["corp_code"], name=row["corp_name"],
                              stock_code=row.get("stock_code", ""), market=row["corp_cls"])
            session.add(company)
            session.flush()
        else:
            company.name, company.stock_code, company.market = row["corp_name"], row.get("stock_code", ""), row["corp_cls"]
        receipt = row["rcept_no"]
        regular = any(name in row["report_nm"] for name in ("사업보고서", "반기보고서", "분기보고서"))
        if not session.get(Filing, receipt):
            session.add(Filing(receipt=receipt, corp_code=company.corp_code, title=row["report_nm"],
                               filed_on=datetime.strptime(row["rcept_dt"], "%Y%m%d").date(),
                               regular=regular, remarks=row.get("rm", "")))
            session.flush()
            enqueue(session, f"document:{receipt}", "document", {"receipt": receipt})
        else:
            # 원공시의 정정/철회 비고가 사후 변경되는 경우도 반영합니다.
            session.get(Filing, receipt).remarks = row.get("rm", "")


def schedule_live():
    with Session.begin() as session:
        state = session.get(State, "last_poll_scheduled")
        previous = datetime.fromisoformat(state.value["at"]) if state else None
        if previous and (now() - previous).total_seconds() < settings.poll_seconds:
            return
        start = min(today() - timedelta(days=2), previous.date() - timedelta(days=2)) if previous else today() - timedelta(days=2)
        # 서버가 오래 꺼져 있어도 3개월 제한 안에서 검색 창을 나눕니다.
        cursor = start
        cycle = now().strftime("%Y%m%d%H%M%S")
        while cursor <= today():
            end = min(cursor + timedelta(days=89), today())
            for market in ("Y", "K"):
                key = f"live:{market}:{cycle}:{cursor.isoformat()}"
                enqueue(session, key + ":1", "live", {"prefix": key, "start": cursor.isoformat(),
                        "end": end.isoformat(), "market": market, "page": 1})
            cursor = end + timedelta(days=1)
        put_state(session, "last_poll_scheduled", {"at": now().isoformat()})


def schedule_history():
    with Session.begin() as session:
        for market in ("Y", "K"):
            key = f"history_cursor:{market}"
            state = session.get(State, key)
            if session.get(State, f"history_anchor:{market}") is None:
                put_state(session, f"history_anchor:{market}", {"end": today().isoformat()})
            if state and state.value.get("done"):
                continue
            payload = dict(state.value) if state else {"end": today().isoformat(), "page": 1}
            end = date.fromisoformat(payload["end"])
            start = max(date(settings.backfill_start_year, 1, 1), end - timedelta(days=89))
            prefix = f"history:{market}:{start.isoformat()}:{end.isoformat()}"
            payload.update(start=start.isoformat(), market=market, prefix=prefix)
            enqueue(session, prefix + f":{payload['page']}", "history", payload)
            put_state(session, key, payload)


def process_scan(dart, job):
    p = job.payload
    result = dart.filings(date.fromisoformat(p["start"]), date.fromisoformat(p["end"]),
                         p["market"], p["page"], job.kind == "history")
    with Session.begin() as session:
        ingest(session, result.get("list", []))
        more = p["page"] < int(result.get("total_page", 0))
        if more:
            following = {**p, "page": p["page"] + 1, "total_pages": int(result.get("total_page", 0)),
                         "last_page_completed": p["page"]}
            enqueue(session, p["prefix"] + f":{following['page']}", job.kind, following)
        if job.kind == "history":
            if more:
                put_state(session, f"history_cursor:{p['market']}", following)
            else:
                next_end = date.fromisoformat(p["start"]) - timedelta(days=1)
                done = next_end < date(settings.backfill_start_year, 1, 1)
                put_state(session, f"history_cursor:{p['market']}", {"end": next_end.isoformat(), "page": 1, "done": done})
        else:
            put_state(session, "last_poll_completed", {"at": now().isoformat()})


def process_document(dart, job):
    receipt = job.payload["receipt"]
    archive = dart.document(receipt)
    documents = document_texts(archive)
    directory = settings.data_dir / "documents" / receipt[:4]
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{receipt}.zip"
    temporary = target.with_suffix(".tmp")
    temporary.write_bytes(archive)
    temporary.replace(target)
    with Session.begin() as session:
        filing = session.get(Filing, receipt)
        filing.document_path = str(target.resolve())
        filing.document_hash = hashlib.sha256(archive).hexdigest()
        if not filing.regular:
            return
        analyze_document(session, filing, documents)


def analyze_document(session, filing, documents):
    # 주 문서가 여러 개면 보고기간 일치 여부를 확인합니다.
    periods = [parse_period(text, filing.title) for _, text in documents]
    ready = [p for p in periods if p["status"] == "ready"]
    identities = {(p["year"], p["quarter"]) for p in ready}
    filing.period = ready[0] if len(identities) == 1 else {"status": "review", "reason": "주 문서 보고기간 확인 필요"}
    filing.orders = parse_orders(documents)
    if filing.period["status"] == "ready" and filing.period["year"] >= settings.backfill_start_year:
        for basis in ("CFS", "OFS"):
            enqueue(session, f"financial:{filing.receipt}:{basis}", "financial", {"receipt": filing.receipt, "basis": basis})


def reanalyze():
    init_db()
    from pathlib import Path

    with worker_lock(), Session.begin() as session:
        count = 0
        for filing in session.scalars(select(Filing).where(Filing.regular, Filing.document_path.is_not(None))):
            analyze_document(session, filing, document_texts(Path(filing.document_path).read_bytes()))
            count += 1
        log.info("기존 원문 %s건 재분석 완료", count)


def process_financial(dart, job):
    receipt, basis = job.payload["receipt"], job.payload["basis"]
    with Session() as session:
        filing = session.get(Filing, receipt)
        period, corp_code, filed_on = filing.period, filing.corp_code, filing.filed_on
    rows, found_other, matched_year = [], False, None
    candidates = period.get("year_candidates", [period["year"]])
    for year in candidates:
        result = dart.financials(corp_code, year, period["report_code"], basis)
        candidate_rows = result.get("list", [])
        if not candidate_rows:
            continue
        found_other = True
        if {row.get("rcept_no") for row in candidate_rows} == {receipt}:
            rows, matched_year = candidate_rows, year
            break
    if not rows and not found_other:
        # 정기공시 등록과 재무 API 반영 사이의 지연을 고려합니다.
        if (today() - filed_on).days < 30:
            raise DartError("013", f"{basis} 재무정보 반영 대기")
        return "unavailable", f"{basis} 재무정보 미제공; 누락을 0으로 취급하지 않음"
    if not rows:
        # 이 API는 접수번호로 조회할 수 없으므로 과거 원공시에 최신 정정값을 붙이면 안 됩니다.
        return ("superseded" if len(candidates) == 1 else "review"), "API가 다른 접수번호를 반환하여 사업연도/정정본 대응 확인 필요"
    metrics, issues = extract_metrics(rows, period["quarter"])
    with Session.begin() as session:
        stored_filing = session.get(Filing, receipt)
        stored_filing.period = {**period, "year": matched_year}
        session.merge(Statement(key=f"{receipt}:{basis}", receipt=receipt, corp_code=corp_code,
                                year=matched_year, quarter=period["quarter"], basis=basis,
                                metrics=metrics, raw=rows, issues=issues))
    return "done", None


def process_one(dart):
    priority = case((Job.kind == "live", 0), (Job.kind == "financial", 1),
                    (Job.kind == "document", 2), else_=3)
    with Session.begin() as session:
        job = session.scalar(select(Job).where(Job.state.in_(["pending", "retry"]), Job.available_at <= now())
                             .order_by(priority, Job.available_at, Job.key).limit(1))
        if not job:
            return False
        job.state = "running"
        job.attempts += 1
        job.available_at = now()
    try:
        outcome = None
        if job.kind in ("live", "history"):
            process_scan(dart, job)
        elif job.kind == "document":
            process_document(dart, job)
        elif job.kind == "financial":
            outcome = process_financial(dart, job)
        with Session.begin() as session:
            record = session.get(Job, job.key)
            record.state, record.error = outcome or ("done", None)
            record.available_at = now()
            put_state(session, "last_job_completed", {"at": record.available_at.isoformat(), "kind": job.kind})
        log.info("%s %s", job.kind, job.key)
    except QuotaExceeded:
        tomorrow = datetime.combine(today() + timedelta(days=1), datetime.min.time(), ZoneInfo("Asia/Seoul"))
        with Session.begin() as session:
            record = session.get(Job, job.key)
            record.state, record.error = "retry", "일일 요청 한도; 다음 날 재개"
            record.available_at = tomorrow.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
        raise
    except DartError as exc:
        with Session.begin() as session:
            record = session.get(Job, job.key)
            record.state = "retry" if job.attempts < 20 else "review"
            record.error = str(exc)
            record.available_at = now() + timedelta(seconds=min(86400, 300 * 2 ** min(job.attempts, 8)))
        log.warning("%s: %s", job.key, exc)
    except Exception as exc:
        # 인증키가 들어간 요청 URL이나 임의 원문을 예외 메시지로 저장하지 않습니다.
        with Session.begin() as session:
            record = session.get(Job, job.key)
            record.state, record.error = "review", f"분석 검토 필요 ({type(exc).__name__})"
        log.error("%s: %s", job.key, type(exc).__name__)
    return True


def run(limit=None, history=True):
    init_db()
    if not settings.dart_api_key.get_secret_value():
        raise RuntimeError(".env의 DART_API_KEY가 필요합니다")
    with worker_lock():
        with Session.begin() as session:
            for job in session.scalars(select(Job).where(Job.state == "running")):
                job.state = "pending"  # 중단된 단일 워커의 작업을 복구
        dart, count = Dart(), 0
        while limit is None or count < limit:
            with Session.begin() as session:
                put_state(session, "worker_heartbeat", {"at": now().isoformat()})
            schedule_live()
            if history:
                schedule_history()
            try:
                processed = process_one(dart)
            except QuotaExceeded:
                log.warning("일일 한도 도달; 자정 이후 재개")
                time.sleep(30)
                continue
            if processed:
                count += 1
            else:
                if limit is not None:
                    break
                time.sleep(2)


def sample(codes):
    init_db()
    with worker_lock():
        with Session.begin() as session:
            for job in session.scalars(select(Job).where(Job.state == "running")):
                job.state = "pending"
        dart = Dart()
        for code in codes:
            # 연결/별도, 분기/연간 등 최근 2개 연도의 실제 공시를 검증하는 명령입니다.
            result = dart.request("list.json", corp_code=code, bgn_de=f"{today().year - 1}0101",
                                  end_de=today().strftime("%Y%m%d"), pblntf_ty="A", page_count=100,
                                  last_reprt_at="Y", sort="date", sort_mth="desc")
            with Session.begin() as session:
                ingest(session, result.get("list", []))
        while process_one(dart):
            pass


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int)
    parser.add_argument("--no-history", action="store_true")
    parser.add_argument("--sample", nargs="+", metavar="CORP_CODE")
    parser.add_argument("--reanalyze", action="store_true")
    arguments = parser.parse_args()
    try:
        if arguments.reanalyze:
            reanalyze()
        elif arguments.sample:
            sample(arguments.sample)
        else:
            run(arguments.limit, not arguments.no_history)
    except KeyboardInterrupt:
        pass
