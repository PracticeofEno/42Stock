from app.screener import get_growth_screener

def test_screener_runs_and_returns_structure():
    res_qoq = get_growth_screener(basis="CFS", mode="qoq")
    assert isinstance(res_qoq, list)
    if res_qoq:
        item = res_qoq[0]
        assert "corp_code" in item
        assert "name" in item
        assert "stock_code" in item
        assert "market" in item
        assert "consecutive_quarters" in item
        assert item["consecutive_quarters"] >= 3
        assert "history" in item
        assert len(item["history"]) >= 4

    res_yoy = get_growth_screener(basis="CFS", mode="yoy")
    assert isinstance(res_yoy, list)
    if res_yoy:
        item = res_yoy[0]
        assert item["consecutive_quarters"] >= 3
