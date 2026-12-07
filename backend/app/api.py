import copy
from contextlib import asynccontextmanager
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, or_, select
from sqlalchemy.orm import defer

from .config import settings
from .db import Company, Filing, Job, Session, State, Statement, init_db, now
from .finance import derive_quarters, derive_ttm, ratio
from .market import get_stock_market_info
from .progress import progress_snapshot
from .screener import get_growth_screener


@asynccontextmanager
async def lifespan(app):
    init_db()
    yield


app = FastAPI(title="42stock · 한국 기업 재무정보", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
                   allow_methods=["GET"], allow_headers=["*"])


def company_dict(company):
    return {"corp_code": company.corp_code, "name": company.name,
            "stock_code": company.stock_code, "market": "KOSPI" if company.market == "Y" else "KOSDAQ"}


def filing_dict(filing, jobs):
    return {"receipt": filing.receipt, "title": filing.title, "date": filing.filed_on.isoformat(),
            "regular": filing.regular, "remarks": filing.remarks, "downloaded": bool(filing.document_path),
            "period": filing.period, "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={filing.receipt}",
            "jobs": [{"kind": j.kind, "basis": j.payload.get("basis"), "state": j.state,
                      "error": j.error} for j in jobs if j.payload.get("receipt") == filing.receipt]}


@app.get("/health")
def health():
    with Session() as session:
        session.execute(select(1))
    return {"status": "ok"}


@app.get("/api/status")
def status():
    with Session() as session:
        return status_summary(session)


def status_summary(session):
        states = {s.key: s.value for s in session.scalars(select(State))}
        heartbeat = states.get("worker_heartbeat", {}).get("at")
        running = bool(heartbeat and 0 <= (now() - datetime.fromisoformat(heartbeat)).total_seconds() < 90)
        return {"configured": bool(settings.dart_api_key.get_secret_value()), "worker_running": running,
                "companies": session.scalar(select(func.count()).select_from(Company)),
                "filings": session.scalar(select(func.count()).select_from(Filing)),
                "statements": session.scalar(select(func.count()).select_from(Statement)),
                "jobs": dict(session.execute(select(Job.state, func.count()).group_by(Job.state)).all()),
                "quota": states.get("quota"), "daily_budget": settings.dart_daily_budget,
                "last_poll": states.get("last_poll_completed", {}).get("at"),
                "poll_seconds": settings.poll_seconds,
                "backfill": {k.split(":")[-1]: v for k, v in states.items() if k.startswith("history_cursor:")}}


@app.get("/api/progress")
def progress():
    with Session() as session:
        return progress_snapshot(session, status_summary(session))


@app.get("/api/companies")
def companies(q: str = Query("", max_length=100), market: str | None = Query(None, pattern="^(Y|K)$"),
              page: int = Query(1, ge=1), limit: int = Query(30, ge=1, le=100)):
    query = select(Company)
    if q.strip():
        # 사용자 입력의 %/_ 문자를 LIKE 패턴으로 해석하지 않습니다.
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.where(or_(Company.name.ilike(f"%{escaped}%", escape="\\"),
                               Company.stock_code.ilike(f"%{escaped}%", escape="\\")))
    if market:
        query = query.where(Company.market == market)
    with Session() as session:
        total = session.scalar(select(func.count()).select_from(query.subquery()))
        has_statement = select(Statement.key).where(Statement.corp_code == Company.corp_code).exists()
        rows = session.scalars(query.order_by(has_statement.desc(), Company.name).offset((page - 1) * limit).limit(limit))
        return {"items": [company_dict(c) for c in rows], "total": total, "page": page, "limit": limit}


@app.get("/api/screener/consecutive-growth")
def screener_consecutive_growth(
    mode: str = Query("qoq", pattern="^(qoq|yoy)$"),
    basis: str = Query("CFS", pattern="^(CFS|OFS)$"),
    market: str | None = Query(None, pattern="^(Y|K)$"),
    q: str = Query("", max_length=100),
):
    items = get_growth_screener(basis=basis, mode=mode)
    if market:
        target_market = "KOSPI" if market == "Y" else "KOSDAQ"
        items = [item for item in items if item["market"] == target_market]
    if q.strip():
        term = q.strip().lower()
        items = [item for item in items if term in item["name"].lower() or term in item["stock_code"]]
    return {
        "mode": mode,
        "basis": basis,
        "total": len(items),
        "items": items,
    }


@app.get("/api/companies/{corp_code}")
def company(corp_code: str, basis: str = Query("CFS", pattern="^(CFS|OFS)$"),
            mode: str = Query("quarter", pattern="^(quarter|annual|ttm)$"),
            start: int = Query(2015, ge=2015), end: int | None = Query(None, ge=2015)):
    end = end or datetime.now(ZoneInfo("Asia/Seoul")).year
    with Session() as session:
        record = session.get(Company, corp_code)
        if not record:
            raise HTTPException(404, "수집된 기업을 찾을 수 없습니다")
        filings = list(session.scalars(select(Filing).options(defer(Filing.orders)).where(Filing.corp_code == corp_code)
                                       .order_by(Filing.filed_on.desc(), Filing.receipt.desc())))
        job_keys = [key for f in filings[:60] for key in
                    (f"document:{f.receipt}", f"financial:{f.receipt}:CFS", f"financial:{f.receipt}:OFS")]
        jobs = list(session.scalars(select(Job).where(Job.key.in_(job_keys), Job.state != "done")))
        statements = list(session.scalars(select(Statement).options(defer(Statement.raw)).where(Statement.corp_code == corp_code,
                                                                  Statement.basis == basis)
                                          .order_by(Statement.receipt.desc())))
        filing_map = {f.receipt: f for f in filings}
        latest = {}
        for statement in statements:
            filing = filing_map[statement.receipt]
            if "철" in filing.remarks:
                continue
            latest.setdefault((statement.year, statement.quarter), statement)
        points = []
        for (year, quarter), statement in sorted(latest.items()):
            filing = filing_map[statement.receipt]
            newer = next((f for f in filings if f.period and f.period.get("year") == year
                          and f.period.get("quarter") == quarter and f.receipt > statement.receipt
                          and "철" not in f.remarks), None)
            points.append({"year": year, "quarter": quarter, "basis": basis,
                           "label": f"{year} Q{quarter}", "receipt": statement.receipt,
                           "filed_on": filing.filed_on.isoformat(), "end": filing.period.get("end"),
                           "metrics": copy.deepcopy(statement.metrics), "issues": statement.issues,
                           "newer_pending": newer.receipt if newer else None,
                           "raw": [],
                           "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={statement.receipt}"})
        derive_quarters(points)
        if mode == "ttm":
            points = derive_ttm(points)
        points = [p for p in points if start <= p["year"] <= end and (mode != "annual" or p["quarter"] == 4)]
        market_info = get_stock_market_info(record.stock_code)
        for point in points:
            if mode == "annual":
                point["label"] = str(point["year"])
                for metric in point["metrics"].values():
                    if metric["kind"] == "flow":
                        metric["value"], metric["derived"] = metric["cumulative"], False
                        metric.pop("source_receipts", None)
            point["ratios"] = {
                "debt_ratio": ratio(point["metrics"], "liabilities", "equity"),
                "current_ratio": ratio(point["metrics"], "current_assets", "current_liabilities"),
                "operating_margin": ratio(point["metrics"], "operating_profit", "revenue"),
                "net_margin": ratio(point["metrics"], "net_profit", "revenue"),
                "cost_ratio": ratio(point["metrics"], "cost_of_sales", "revenue"),
                "sga_ratio": ratio(point["metrics"], "sga", "revenue"),
                "gross_margin": ratio(point["metrics"], "gross_profit", "revenue"),
                "roe": ratio(point["metrics"], "net_profit", "equity"),
                "roa": ratio(point["metrics"], "net_profit", "assets"),
            }
            qp_key = f"{point['year']}-Q{point['quarter']}"
            price = market_info.get("quarterly_prices", {}).get(qp_key) if market_info else None
            if price is None and market_info and points and point == points[-1]:
                price = market_info.get("current_price")
            point["price"] = price

            val_obj = None
            if market_info and price:
                bps = market_info.get("bps")
                eps = market_info.get("eps")
                cur_pbr = market_info.get("pbr")
                cur_per = market_info.get("per")
                p_pbr = cur_pbr if (point == points[-1] and cur_pbr) else (round(price / bps, 2) if bps and bps > 0 else None)
                p_per = cur_per if (point == points[-1] and cur_per) else (round(price / eps, 2) if eps and eps > 0 else None)
                val_obj = {"per": p_per, "pbr": p_pbr, "eps": eps, "bps": bps}
            point["valuation"] = val_obj

        regular = next((f for f in filings if f.regular and f.orders and "철" not in f.remarks), None)
        return {"company": company_dict(record), "basis": basis, "mode": mode, "points": points,
                "filings": [filing_dict(f, jobs) for f in filings[:60]],
                "valuation": market_info,
                "orders": {"receipt": regular.receipt, "filed_on": regular.filed_on.isoformat(),
                           "period": regular.period, "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={regular.receipt}",
                           **regular.orders} if regular else None}


@app.get("/api/companies/{corp_code}/statements/{receipt}")
def statement_accounts(corp_code: str, receipt: str, basis: str = Query("CFS", pattern="^(CFS|OFS)$")):
    with Session() as session:
        statement = session.get(Statement, f"{receipt}:{basis}")
        if not statement or statement.corp_code != corp_code:
            raise HTTPException(404, "이 기업/접수번호의 재무계정을 찾을 수 없습니다")
        return {"receipt": receipt, "basis": basis, "raw": statement.raw}
