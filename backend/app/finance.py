"""재무값은 Decimal로 계산하고 JSON에는 십진수 문자열로 저장합니다."""
import copy
import re
from decimal import Decimal, InvalidOperation


def amount(text):
    if text is None:
        return None
    cleaned = str(text).strip().replace(",", "").replace(" ", "").replace("−", "-")
    if cleaned in ("", "-", "—", "N/A", "해당없음"):
        return None
    if cleaned.startswith("(") and cleaned.endswith(")"):
        cleaned = "-" + cleaned[1:-1]
    try:
        value = Decimal(cleaned)
        return value if value.is_finite() else None
    except InvalidOperation:
        return None


def norm(text):
    return re.sub(r"[\s·ㆍ,()\[\]]", "", text or "")


# 계정 ID를 우선하고, 정확히 일치하는 한국어 이름을 보조로 사용합니다.
# 합계와 세부 항목을 동시에 더하거나 비슷한 이름을 추측하지 않습니다.
ACCOUNTS = {
    "assets": ("BS", ["ifrs-full_Assets"], ["자산총계", "자산"]),
    "liabilities": ("BS", ["ifrs-full_Liabilities"], ["부채총계", "부채"]),
    "equity": ("BS", ["ifrs-full_Equity"], ["자본총계", "자본"]),
    "current_assets": ("BS", ["ifrs-full_CurrentAssets"], ["유동자산"]),
    "current_liabilities": ("BS", ["ifrs-full_CurrentLiabilities"], ["유동부채"]),
    "noncurrent_liabilities": ("BS", ["ifrs-full_NoncurrentLiabilities"], ["비유동부채"]),
    "cash": ("BS", ["ifrs-full_CashAndCashEquivalents"], ["현금및현금성자산"]),
    "inventory": ("BS", ["ifrs-full_Inventories"], ["재고자산"]),
    "receivables": ("BS", [], ["매출채권", "매출채권및기타채권"]),
    "short_borrowings": ("BS", ["dart_ShortTermBorrowings"], ["단기차입금"]),
    "long_borrowings": ("BS", ["dart_LongTermBorrowingsGross"], ["장기차입금"]),
    "current_long_debt": ("BS", [], ["유동성장기차입금", "유동성장기부채"]),
    "bonds": ("BS", ["dart_BondsIssued"], ["사채"]),
    "current_bonds": ("BS", [], ["유동성사채"]),
    "lease_current": ("BS", ["ifrs-full_LeaseLiabilitiesCurrent"], ["유동리스부채", "단기리스부채"]),
    "lease_noncurrent": ("BS", ["ifrs-full_LeaseLiabilitiesNoncurrent"], ["비유동리스부채", "장기리스부채"]),
    "revenue": ("IS", ["ifrs-full_Revenue", "ifrs-full_RevenueFromContractsWithCustomers"],
                ["매출액", "수익매출액", "영업수익"]),
    "cost_of_sales": ("IS", ["ifrs-full_CostOfSales"], ["매출원가", "영업원가"]),
    "gross_profit": ("IS", ["ifrs-full_GrossProfit"], ["매출총이익"]),
    "operating_profit": ("IS", ["dart_OperatingIncomeLoss"], ["영업이익", "영업이익손실"]),
    "sga": ("IS", ["dart_TotalSellingGeneralAdministrativeExpenses", "ifrs-full_SellingGeneralAdministrativeExpense"],
            ["판매비와관리비", "판관비", "판매비및일반관리비"]),
    "net_profit": ("IS", ["ifrs-full_ProfitLoss"], ["당기순이익", "당기순이익손실", "분기순이익", "분기순이익손실", "반기순이익", "반기순이익손실"]),
    "operating_cashflow": ("CF", ["ifrs-full_CashFlowsFromUsedInOperatingActivities"],
                           ["영업활동현금흐름", "영업활동으로인한현금흐름"]),
    "investing_cashflow": ("CF", ["ifrs-full_CashFlowsFromUsedInInvestingActivities"],
                           ["투자활동현금흐름", "투자활동으로인한현금흐름"]),
    "financing_cashflow": ("CF", ["ifrs-full_CashFlowsFromUsedInFinancingActivities"],
                           ["재무활동현금흐름", "재무활동으로인한현금흐름"]),
    "capex": ("CF", ["ifrs-full_PurchaseOfPropertyPlantAndEquipment"], ["유형자산의취득", "유형자산취득"]),
}


def extract_metrics(rows, quarter):
    metrics, issues = {}, []
    for name, (statement, ids, aliases) in ACCOUNTS.items():
        candidates = [row for row in rows if row.get("sj_div") in (
            ("IS", "CIS") if statement == "IS" else (statement,)
        ) and not row.get("account_detail", "-").strip(" -")]
        matches = []
        for account_id in ids:
            matches = [row for row in candidates if row.get("account_id") == account_id]
            if matches:
                break
        if not matches:
            for alias in aliases:
                matches = [row for row in candidates if norm(row.get("account_nm")) == norm(alias)]
                if matches:
                    break
        if not matches:
            continue
        # IS/CIS에 같은 사실이 반복되는 경우에만 하나로 취급합니다.
        values = {(row.get("thstrm_amount"), row.get("thstrm_add_amount"), row.get("currency", "KRW"))
                  for row in matches}
        if len(values) != 1:
            issues.append(f"{name}: 중복 계정의 값이 달라 검토 필요")
            continue
        row = matches[0]
        current, cumulative = amount(row.get("thstrm_amount")), amount(row.get("thstrm_add_amount"))
        if statement == "BS":
            value, cumulative = current, None
        elif statement == "CF":
            cumulative = current if cumulative is None else cumulative
            value = cumulative if quarter == 1 else None
        else:
            value = current if quarter != 4 else None
            if quarter in (1, 4):
                cumulative = current if cumulative is None else cumulative
        metrics[name] = {
            "value": str(value) if value is not None else None,
            "cumulative": str(cumulative) if cumulative is not None else None,
            "kind": "stock" if statement == "BS" else "flow",
            "currency": row.get("currency") or "KRW",
            "account": row.get("account_nm"),
            "account_id": row.get("account_id"),
            "derived": False,
        }
    for required in ("assets", "liabilities", "equity", "revenue", "operating_profit", "net_profit"):
        if required not in metrics:
            issues.append(f"{required}: 자동 매핑되지 않음")
    return metrics, issues


def derive_quarters(points):
    """기간/회계기준/통화가 같은 직전 누적값이 있을 때에만 차감합니다."""
    lookup = {(p["year"], p["quarter"], p["basis"]): p for p in points}
    for point in points:
        previous = lookup.get((point["year"], point["quarter"] - 1, point["basis"]))
        for name, metric in point["metrics"].items():
            if metric["kind"] != "flow" or metric["value"] is not None or not previous:
                continue
            matching = previous["metrics"].get(name)
            if matching and metric["currency"] == matching["currency"]:
                current, before = amount(metric["cumulative"]), amount(matching["cumulative"])
                if current is not None and before is not None:
                    metric["value"] = str(current - before)
                    metric["derived"] = True
                    metric["source_receipts"] = [previous["receipt"], point["receipt"]]
    return points


def ratio(metrics, numerator, denominator):
    top, bottom = metrics.get(numerator), metrics.get(denominator)
    if not top or not bottom or top["currency"] != bottom["currency"]:
        return None
    a, b = amount(top["value"]), amount(bottom["value"])
    if a is None or b is None or b <= 0:
        return None
    return str((a / b * 100).quantize(Decimal("0.01")))


def derive_ttm(points):
    """최근 4분기 연속 데이터가 있는 경우 flow 지표를 합산한 TTM 포인트를 반환합니다."""
    point_map = {(p["year"], p["quarter"], p["basis"]): p for p in points}
    ttm_points = []
    for point in points:
        needed = []
        cur_y, cur_q = point["year"], point["quarter"]
        for offset in range(4):
            q = cur_q - offset
            y = cur_y
            while q <= 0:
                q += 4
                y -= 1
            needed.append((y, q, point["basis"]))
        quarters = [point_map.get(k) for k in needed]
        if any(q is None for q in quarters):
            continue

        ttm_point = {
            **point,
            "label": f"{cur_y} Q{cur_q} (TTM)",
            "metrics": copy.deepcopy(point["metrics"]),
        }
        for name, metric in ttm_point["metrics"].items():
            if metric.get("kind") == "flow":
                vals = []
                ok = True
                for q_pt in quarters:
                    m = q_pt["metrics"].get(name)
                    if m and m.get("value") is not None and m.get("currency") == metric.get("currency"):
                        v = amount(m["value"])
                        if v is not None:
                            vals.append(v)
                        else:
                            ok = False
                            break
                    else:
                        ok = False
                        break
                if ok and len(vals) == 4:
                    metric["value"] = str(sum(vals))
                    metric["derived"] = True
                    metric["source_receipts"] = [q_pt["receipt"] for q_pt in quarters]
                else:
                    metric["value"] = None
        ttm_points.append(ttm_point)
    return ttm_points

