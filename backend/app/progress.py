from datetime import date, datetime, timedelta
from math import ceil
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from .config import settings
from .db import Company, Filing, Job, State, Statement, now


def history_progress(cursor, anchor_end, start_year):
    start = date(start_year, 1, 1)
    anchor = date.fromisoformat(anchor_end)
    total_days = max(1, (anchor - start).days + 1)
    end = date.fromisoformat(cursor.get("end", anchor_end))
    completed_days = total_days if cursor.get("done") else min(total_days, max(0, (anchor - end).days))
    return {"market": cursor.get("market"), "start": cursor.get("start"), "end": cursor.get("end"),
            "page": cursor.get("page", 1), "total_pages": cursor.get("total_pages"),
            "last_page_completed": cursor.get("last_page_completed", 0),
            "done": bool(cursor.get("done")), "anchor_end": anchor_end,
            "completed_windows": ceil(total_days / 90) if cursor.get("done") else completed_days // 90,
            "total_windows": ceil(total_days / 90), "completed_days": completed_days,
            "total_days": total_days, "search_percent": round(completed_days / total_days * 100, 1)}


def job_view(session, job):
    if job is None:
        return None
    receipt = job.payload.get("receipt")
    filing = session.get(Filing, receipt) if receipt else None
    company = session.get(Company, filing.corp_code) if filing else None
    return {"kind": job.kind, "receipt": receipt, "basis": job.payload.get("basis"),
            "company": company.name if company else None, "title": filing.title if filing else None,
            "market": job.payload.get("market"), "start": job.payload.get("start"),
            "end": job.payload.get("end"), "page": job.payload.get("page"),
            "at": job.available_at.isoformat(), "state": job.state, "error": job.error,
            "attempts": job.attempts,
            "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={receipt}" if receipt else None}


def progress_snapshot(session, summary):
    timestamp = now()
    today = datetime.now(ZoneInfo("Asia/Seoul")).date().isoformat()
    quota = summary.get("quota") or {}
    daily_count = quota.get("count", 0) if quota.get("date") == today else 0
    current = session.scalar(select(Job).where(Job.state == "running").order_by(Job.available_at).limit(1))
    if not summary["configured"]:
        phase = "needs_key"
    elif not summary["worker_running"]:
        phase = "stopped"
    elif daily_count >= settings.dart_daily_budget:
        phase = "quota_wait"
    elif current:
        phase = "active"
    else:
        eligible = session.scalar(select(Job.key).where(Job.state.in_(["pending", "retry"]),
                                                       Job.available_at <= timestamp).limit(1))
        phase = "active" if eligible else "idle"
    states = {s.key: s.value for s in session.scalars(select(State))}
    market_progress = {}
    for market in ("Y", "K"):
        cursor = states.get(f"history_cursor:{market}")
        if cursor:
            anchor = states.get(f"history_anchor:{market}", {}).get("end", today)
            market_progress[market] = history_progress(cursor, anchor, settings.backfill_start_year)
    next_retry = session.scalar(select(func.min(Job.available_at)).where(Job.state == "retry"))
    next_poll_at = states.get("last_poll_scheduled", {}).get("at")
    next_poll = datetime.fromisoformat(next_poll_at) + timedelta(seconds=settings.poll_seconds) if next_poll_at else None
    recent = session.scalars(select(Job).where(Job.state.in_(["done", "unavailable", "superseded"]))
                             .order_by(Job.available_at.desc()).limit(6))
    attention = session.scalars(select(Job).where(Job.state.in_(["retry", "review"]))
                                .order_by(Job.available_at).limit(6))
    return {**summary, "as_of": timestamp.isoformat(), "phase": phase,
            "quota": {"date": today, "count": daily_count},
            "downloaded": session.scalar(select(func.count()).select_from(Filing).where(Filing.document_path.is_not(None))),
            "regular_filings": session.scalar(select(func.count()).select_from(Filing).where(Filing.regular)),
            "financial_reports": session.scalar(select(func.count(func.distinct(Statement.receipt)))),
            "current": job_view(session, current), "history": market_progress,
            "queue": [{"kind": kind, "state": state, "count": count} for kind, state, count in
                      session.execute(select(Job.kind, Job.state, func.count()).group_by(Job.kind, Job.state))],
            "recent": [job_view(session, job) for job in recent],
            "attention": [job_view(session, job) for job in attention],
            "next_retry": next_retry.isoformat() if next_retry else None,
            "next_poll": next_poll.isoformat() if next_poll else None,
            "last_completed": states.get("last_job_completed", {}).get("at")}
