import time
from collections import defaultdict
from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.orm import defer
from app.db import Session, Statement, Company
from app.finance import amount, derive_quarters

_SCREENER_CACHE = {}

def get_growth_screener(basis="CFS", mode="qoq"):
    """
    mode: 'qoq' or 'yoy'
    basis: 'CFS' or 'OFS'
    returns list of companies with >= 3 consecutive quarters of revenue and operating profit growth
    """
    cache_key = f"{basis}:{mode}"
    now_ts = time.time()
    if cache_key in _SCREENER_CACHE:
        cached_ts, cached_data = _SCREENER_CACHE[cache_key]
        if now_ts - cached_ts < 300:  # 5 min cache
            return cached_data

    with Session() as s:
        companies = {c.corp_code: c for c in s.scalars(select(Company))}
        # Load primary basis statements from 2023 onwards
        statements = list(s.scalars(
            select(Statement)
            .options(defer(Statement.raw), defer(Statement.issues))
            .where(Statement.year >= 2023, Statement.basis == basis)
            .order_by(Statement.corp_code, Statement.receipt.desc())
        ))

        by_corp = defaultdict(list)
        for st in statements:
            by_corp[st.corp_code].append(st)

        # For companies with no CFS, fallback to OFS if basis is CFS
        if basis == "CFS":
            missing_corps = set(companies.keys()) - set(by_corp.keys())
            if missing_corps:
                ofs_statements = list(s.scalars(
                    select(Statement)
                    .options(defer(Statement.raw), defer(Statement.issues))
                    .where(Statement.year >= 2023, Statement.basis == "OFS", Statement.corp_code.in_(missing_corps))
                    .order_by(Statement.corp_code, Statement.receipt.desc())
                ))
                for st in ofs_statements:
                    by_corp[st.corp_code].append(st)

    results = []
    for corp_code, st_list in by_corp.items():
        company = companies.get(corp_code)
        if not company:
            continue

        actual_basis = st_list[0].basis
        latest = {}
        for st in st_list:
            latest.setdefault((st.year, st.quarter), st)

        sorted_quarters = sorted(latest.items())
        if len(sorted_quarters) < 4:
            continue

        points = []
        for (year, quarter), st in sorted_quarters:
            points.append({
                "year": year,
                "quarter": quarter,
                "basis": actual_basis,
                "receipt": st.receipt,
                "metrics": {
                    k: {"value": v.get("value"), "cumulative": v.get("cumulative"), "kind": v.get("kind"), "currency": v.get("currency", "KRW")}
                    for k, v in st.metrics.items()
                }
            })
        derive_quarters(points)

        valid_points = []
        for p in points:
            rev = amount(p["metrics"].get("revenue", {}).get("value"))
            op = amount(p["metrics"].get("operating_profit", {}).get("value"))
            if rev is not None and op is not None:
                valid_points.append({
                    "year": p["year"],
                    "quarter": p["quarter"],
                    "label": f"{p['year']} Q{p['quarter']}",
                    "revenue": rev,
                    "operating_profit": op,
                })

        if len(valid_points) < 4:
            continue

        if mode == "qoq":
            consecutive = 0
            history_points = [valid_points[-1]]
            idx = len(valid_points) - 1
            while idx > 0:
                cur = valid_points[idx]
                prev = valid_points[idx - 1]
                expected_prev_q = 4 if cur["quarter"] == 1 else cur["quarter"] - 1
                expected_prev_y = cur["year"] - 1 if cur["quarter"] == 1 else cur["year"]
                if (prev["year"], prev["quarter"]) != (expected_prev_y, expected_prev_q):
                    break
                if cur["revenue"] > prev["revenue"] and cur["operating_profit"] > prev["operating_profit"]:
                    consecutive += 1
                    history_points.append(prev)
                    idx -= 1
                else:
                    break

            if consecutive >= 3:
                history_points.reverse()
                latest_p = valid_points[-1]
                prev_p = valid_points[-2]
                rev_growth = float((latest_p["revenue"] - prev_p["revenue"]) / prev_p["revenue"] * 100) if prev_p["revenue"] > 0 else None
                op_growth = float((latest_p["operating_profit"] - prev_p["operating_profit"]) / abs(prev_p["operating_profit"]) * 100) if prev_p["operating_profit"] != 0 else None
                results.append({
                    "corp_code": company.corp_code,
                    "name": company.name,
                    "stock_code": company.stock_code,
                    "market": "KOSPI" if company.market == "Y" else "KOSDAQ",
                    "basis": actual_basis,
                    "base_quarter": latest_p["label"],
                    "consecutive_quarters": consecutive,
                    "recent_revenue": str(latest_p["revenue"]),
                    "recent_operating_profit": str(latest_p["operating_profit"]),
                    "revenue_growth": round(rev_growth, 1) if rev_growth is not None else None,
                    "op_growth": round(op_growth, 1) if op_growth is not None else None,
                    "history": [
                        {
                            "label": p["label"],
                            "revenue": str(p["revenue"]),
                            "operating_profit": str(p["operating_profit"]),
                        }
                        for p in history_points
                    ]
                })

        elif mode == "yoy":
            point_map = {(p["year"], p["quarter"]): p for p in valid_points}
            consecutive = 0
            history_points = []
            idx = len(valid_points) - 1
            while idx >= 0:
                cur = valid_points[idx]
                prev_y = point_map.get((cur["year"] - 1, cur["quarter"]))
                if not prev_y:
                    break
                if cur["revenue"] > prev_y["revenue"] and cur["operating_profit"] > prev_y["operating_profit"]:
                    consecutive += 1
                    history_points.append(cur)
                    idx -= 1
                else:
                    break

            if consecutive >= 3:
                history_points.reverse()
                latest_p = valid_points[-1]
                prev_y = point_map[(latest_p["year"] - 1, latest_p["quarter"])]
                rev_growth = float((latest_p["revenue"] - prev_y["revenue"]) / prev_y["revenue"] * 100) if prev_y["revenue"] > 0 else None
                op_growth = float((latest_p["operating_profit"] - prev_y["operating_profit"]) / abs(prev_y["operating_profit"]) * 100) if prev_y["operating_profit"] != 0 else None
                results.append({
                    "corp_code": company.corp_code,
                    "name": company.name,
                    "stock_code": company.stock_code,
                    "market": "KOSPI" if company.market == "Y" else "KOSDAQ",
                    "basis": actual_basis,
                    "base_quarter": latest_p["label"],
                    "consecutive_quarters": consecutive,
                    "recent_revenue": str(latest_p["revenue"]),
                    "recent_operating_profit": str(latest_p["operating_profit"]),
                    "revenue_growth": round(rev_growth, 1) if rev_growth is not None else None,
                    "op_growth": round(op_growth, 1) if op_growth is not None else None,
                    "history": [
                        {
                            "label": p["label"],
                            "revenue": str(p["revenue"]),
                            "operating_profit": str(p["operating_profit"]),
                        }
                        for p in history_points
                    ]
                })

    # Sort results by consecutive_quarters desc, then op_growth desc
    results.sort(key=lambda r: (r["consecutive_quarters"], r["op_growth"] or 0), reverse=True)
    _SCREENER_CACHE[cache_key] = (now_ts, results)
    return results
