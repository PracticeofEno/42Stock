from bs4 import BeautifulSoup

from app.extract import parse_orders, parse_period, table_grid


def test_period_from_document_not_filing_date():
    text = '<p>사업연도</p><p>2025년 01월 01일 부터 2025년 12월 31일 까지</p>'
    period = parse_period(text, "[기재정정]사업보고서 (2025.12)")
    assert (period["year"], period["quarter"], period["report_code"]) == (2025, 4, "11011")
    assert parse_period(text, "반기보고서")["status"] == "review"
    noncalendar = parse_period('<p>사업연도 2025년 04월 01일 부터 2026년 03월 31일 까지</p>', "사업보고서")
    assert noncalendar["quarter"] == 4
    assert noncalendar["year_candidates"] == [2026, 2025]
    dotted = parse_period('<p>사업연도 2026.01.01 부터 2026.03.31 까지</p>', "분기보고서")
    assert dotted["quarter"] == 1


TABLE = '''<p>사업부: 철도</p><p>(단위: 백만원)</p><table>
<tr><th rowspan="2">품목</th><th colspan="2">수주총액</th><th colspan="2">기납품액</th><th colspan="2">수주잔고</th></tr>
<tr><th>수량</th><th>금액</th><th>수량</th><th>금액</th><th>수량</th><th>금액</th></tr>
<tr><td>프로젝트 A</td><td>10</td><td>1,000</td><td>3</td><td>300</td><td>7</td><td>700</td></tr>
<tr><td>합 계</td><td>10</td><td>1,000</td><td>3</td><td>300</td><td>7</td><td>700</td></tr></table>'''


def test_merged_headers_money_columns_and_unit():
    result = parse_orders([("a.xml", TABLE)])
    assert result["status"] == "extracted"
    summary = result["tables"][0]["summary"]
    assert summary["total"] == "1000000000"
    assert summary["backlog"] == "700000000"
    assert len(result["tables"][0]["rows"]) == 2
    assert len(table_grid(BeautifulSoup(TABLE, "html.parser").table)[0]) == 7


def test_no_sum_across_different_scopes_and_missing_unit():
    result = parse_orders([("a.xml", TABLE), ("b.xml", TABLE.replace("철도", "자회사"))])
    assert len(result["tables"]) == 2
    assert "summary" not in result
    assert parse_orders([("a.xml", TABLE.replace("(단위: 백만원)", ""))])["status"] == "review"


def test_missing_is_not_zero_and_bad_total_is_reviewed():
    altered = TABLE.replace("<td>700</td>", "<td>-</td>")
    assert parse_orders([("a.xml", altered)])["tables"][0]["rows"][0]["backlog"] is None
    assert parse_orders([("a.xml", TABLE.replace("<td>700</td>", "<td>500</td>"))])["status"] == "review"


def test_dart_unit_table_and_uppercase_xml():
    text = TABLE.replace('<p>(단위: 백만원)</p>', '<TABLE><TR><TD>(단위: 백만원)</TD></TR></TABLE>')
    parsed = parse_orders([("a.xml", text)])
    assert parsed["tables"][0]["summary"]["backlog"] == "700000000"
    mixed = parse_orders([("a.xml", TABLE.replace("백만원", "백만원, USD"))])
    assert mixed["status"] == "review"
