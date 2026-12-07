from decimal import Decimal

from app.finance import amount, derive_quarters, derive_ttm, extract_metrics, ratio


def row(account, value, sj="BS", cumulative=None, currency="KRW"):
    return {"account_id": account, "account_nm": "테스트", "sj_div": sj,
            "thstrm_amount": value, "thstrm_add_amount": cumulative, "currency": currency}


def test_exact_money_and_missing_values():
    assert amount("9,999,999,999,999,999,999") == Decimal("9999999999999999999")
    assert amount("(1,234)") == -1234
    assert amount("-") is None
    assert amount("NaN") is None
    assert amount("0") == 0


def test_three_month_income_not_cumulative():
    metrics, _ = extract_metrics([row("ifrs-full_Revenue", "120", "IS", "210")], 2)
    assert metrics["revenue"]["value"] == "120"
    assert metrics["revenue"]["cumulative"] == "210"


def test_annual_and_cashflow_need_previous_cumulative():
    m3, _ = extract_metrics([row("ifrs-full_Revenue", "100", "IS", "270"),
                            row("ifrs-full_CashFlowsFromUsedInOperatingActivities", "170", "CF")], 3)
    m4, _ = extract_metrics([row("ifrs-full_Revenue", "400", "IS"),
                            row("ifrs-full_CashFlowsFromUsedInOperatingActivities", "250", "CF")], 4)
    points = [{"year": 2025, "quarter": 3, "basis": "CFS", "receipt": "a", "metrics": m3},
              {"year": 2025, "quarter": 4, "basis": "CFS", "receipt": "b", "metrics": m4}]
    derive_quarters(points)
    assert m4["revenue"]["value"] == "130"
    assert m4["operating_cashflow"]["value"] == "80"
    assert m4["revenue"]["source_receipts"] == ["a", "b"]


def test_cannot_subtract_mixed_basis_or_currency():
    m3, _ = extract_metrics([row("ifrs-full_Revenue", "100", "IS", "270", "USD")], 3)
    m4, _ = extract_metrics([row("ifrs-full_Revenue", "400", "IS")], 4)
    derive_quarters([{"year": 2025, "quarter": 3, "basis": "CFS", "receipt": "a", "metrics": m3},
                     {"year": 2025, "quarter": 4, "basis": "CFS", "receipt": "b", "metrics": m4}])
    assert m4["revenue"]["value"] is None


def test_ambiguous_accounts_and_negative_equity():
    metrics, issues = extract_metrics([row("ifrs-full_Assets", "200"), row("ifrs-full_Assets", "300"),
                                      row("ifrs-full_Liabilities", "100"), row("ifrs-full_Equity", "-50")], 1)
    assert "assets" not in metrics
    assert any("중복" in issue for issue in issues)
    assert ratio(metrics, "liabilities", "equity") is None


def test_derive_ttm():
    points = []
    for y in [2024, 2025]:
        for q in [1, 2, 3, 4]:
            m, _ = extract_metrics([
                row("ifrs-full_Revenue", "100", "IS", "100"),
                row("ifrs-full_Assets", "1000", "BS"),
            ], q)
            # In quarterly mode, flow values are populated
            m["revenue"]["value"] = "100"
            points.append({
                "year": y, "quarter": q, "basis": "CFS", "receipt": f"{y}q{q}",
                "label": f"{y} Q{q}", "metrics": m
            })
    ttm = derive_ttm(points)
    # Total 8 quarters: points from 2024 Q4 onwards have 4 consecutive quarters (5 points: 24Q4, 25Q1, 25Q2, 25Q3, 25Q4)
    assert len(ttm) == 5
    assert ttm[-1]["metrics"]["revenue"]["value"] == "400"
    assert ttm[-1]["metrics"]["assets"]["value"] == "1000"
    assert ttm[-1]["metrics"]["revenue"]["derived"] is True

