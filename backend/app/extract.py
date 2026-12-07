import calendar
import re
from datetime import date
from decimal import Decimal
from html import unescape

from bs4 import BeautifulSoup

from .finance import amount, norm

DATE = r"(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})\s*(?:월|[.\-/])\s*(\d{1,2})\s*(?:일|\.)?"
REPORT_CODES = {1: "11013", 2: "11012", 3: "11014", 4: "11011"}


def parse_period(text, title):
    # 보고서 전체를 DOM으로 만들지 않고 본문 텍스트에서 표지의 사업연도를 찾습니다.
    flat = unescape(re.sub(r"<[^>]*>", " ", text))
    for marker in re.finditer("사업연도", flat):
        dates = re.search(DATE + r"\s*부터\s*" + DATE + r"\s*까지", flat[marker.end():marker.end() + 500])
        if not dates:
            continue
        try:
            start, end = date(*map(int, dates.groups()[:3])), date(*map(int, dates.groups()[3:]))
        except ValueError:
            continue
        months = (end.year - start.year) * 12 + end.month - start.month + 1
        if start.day != 1 or months not in (3, 6, 9, 12) or end.day != calendar.monthrange(end.year, end.month)[1]:
            return {"status": "review", "reason": "정형 분기와 다른 보고기간"}
        quarter = months // 3
        expected = "사업보고서" if quarter == 4 else "반기보고서" if quarter == 2 else "분기보고서"
        if expected not in title:
            return {"status": "review", "reason": "보고서명과 실제 보고기간 불일치"}
        fiscal_end_year = start.year + (start.month != 1)
        return {"status": "ready", "year": fiscal_end_year, "quarter": quarter,
                "year_candidates": list(dict.fromkeys([fiscal_end_year, start.year])),
                "calendar_year": start.month == 1,
                "report_code": REPORT_CODES[quarter], "start": start.isoformat(), "end": end.isoformat()}
    return {"status": "review", "reason": "본문에서 사업연도 시작일/종료일을 확인하지 못함"}


def table_grid(table):
    """병합된 DART 표를 펼쳐 헤더의 수량/금액 열을 구별합니다."""
    grid, carried = [], {}
    for row_index, tr in enumerate(table.find_all("tr")):
        if tr.find_parent("table") is not table:
            continue
        cells, column = {}, 0
        for (r, c), value in carried.items():
            if r == row_index:
                cells[c] = value
        for td in tr.find_all(["td", "th", "te", "tu"], recursive=False):
            while column in cells:
                column += 1
            value = td.get_text(" ", strip=True)
            try:
                colspan = min(int(td.get("colspan", 1)), 100)
                rowspan = min(int(td.get("rowspan", 1)), 100)
            except ValueError:
                colspan = rowspan = 1
            for offset in range(colspan):
                cells[column + offset] = value
                for future in range(1, rowspan):
                    carried[row_index + future, column + offset] = value
            column += colspan
        if cells:
            grid.append([cells.get(i, "") for i in range(max(cells) + 1)])
    width = max(map(len, grid), default=0)
    return [row + [""] * (width - len(row)) for row in grid]


def parse_orders(documents):
    tables, issues = [], []
    for filename, text in documents:
        # XML 파서는 외부 엔티티를 기본적으로 해석하지 않는 BeautifulSoup 빌더를 사용합니다.
        source = re.sub(r"<\?xml[^>]*\?>", "", text, count=1)
        soup = BeautifulSoup(f"<root>{source}</root>", "xml")
        for tag in soup.find_all(True):
            tag.name = tag.name.lower()
            tag.attrs = {key.lower(): value for key, value in tag.attrs.items()}
        for index, table in enumerate(soup.find_all("table")):
            table_text = norm(table.get_text(" ", strip=True))
            if not all(label in table_text for label in ("수주총액", "기납품", "수주잔고")):
                continue
            grid = table_grid(table)
            if not grid:
                continue
            header_rows = []
            for r, row in enumerate(grid[:6]):
                if any("수주총액" in norm(cell) for cell in row):
                    header_rows.append(r)
            if not header_rows:
                continue
            main = header_rows[0]
            last_header = main
            if main + 1 < len(grid) and any(norm(c) in ("수량", "금액") for c in grid[main + 1]):
                last_header += 1
            headers = [norm(" ".join(grid[r][c] for r in range(main, last_header + 1)))
                       for c in range(len(grid[0]))]
            columns = {}
            for name, label in (("total", "수주총액"), ("delivered", "기납품"), ("backlog", "수주잔고")):
                candidates = [c for c, header in enumerate(headers) if label in header and "수량" not in header]
                if len(candidates) == 1:
                    columns[name] = candidates[0]
            # 가장 가까운 단위 표기만 사용하고, 떨어진 재무표의 단위는 가져오지 않습니다.
            context_parts = []
            for sibling in table.previous_siblings:
                value = sibling.get_text(" ", strip=True) if hasattr(sibling, "get_text") else str(sibling)
                if getattr(sibling, "name", None) == "table":
                    # DART는 단위 표기를 별도의 작은 TABLE로 저장하기도 합니다.
                    if "단위" not in value or len(value) > 300:
                        break
                context_parts.insert(0, value)
                if sum(map(len, context_parts)) > 2500:
                    break
            context = " ".join(context_parts) + " " + table.get_text(" ", strip=True)[:350]
            unit_match = re.findall(r"단위\s*[:：]\s*([^\)\n<]{1,70})", context)
            unit = unit_match[-1].strip() if unit_match else None
            multiplier, currency = None, None
            if unit:
                foreign = [word for word in ("USD", "달러", "EUR", "유로", "JPY", "엔", "CNY", "위안") if word in unit.upper()]
                won_units = set(re.findall(r"백만원|천원|억원|원", unit))
                if len(won_units) == 1 and not foreign:
                    name = next(iter(won_units))
                    multiplier, currency = {"백만원": 1_000_000, "천원": 1_000, "억원": 100_000_000, "원": 1}[name], "KRW"
                if not won_units and ("USD" in unit.upper() or "달러" in unit) and not any(w in unit.upper() for w in ("EUR", "JPY", "CNY")):
                    currency = "USD"
                    multiplier = 1_000_000 if "백만" in unit else 1_000 if "천" in unit else 1
            status = "extracted" if len(columns) == 3 and multiplier is not None else "review"
            parsed_rows = []
            for row in grid[last_header + 1:]:
                values = {name: amount(row[c]) for name, c in columns.items()}
                if not any(v is not None for v in values.values()):
                    continue
                label = " · ".join(c for i, c in enumerate(row) if i not in columns.values() and c)[:300]
                item = {"label": label, "is_total": bool(re.search(r"^(합계|총계|계)$", norm(row[0]))),
                        "raw": {name: row[c] for name, c in columns.items()}}
                for name in ("total", "delivered", "backlog"):
                    value = values.get(name)
                    item[name] = str(value * Decimal(multiplier)) if value is not None and multiplier else None
                # '-'는 0으로 강제하지 않습니다. 세 숫자가 모두 있는 경우에만 산식을 검증합니다.
                if all(values.get(k) is not None for k in ("total", "delivered", "backlog")):
                    tolerance = Decimal(2)  # 표기 단위에서의 반올림 오차
                    if abs(values["total"] - values["delivered"] - values["backlog"]) > tolerance:
                        status = "review"
                        issues.append(f"{filename} 표 {index + 1}: 총액-기납품액과 잔고 불일치")
                parsed_rows.append(item)
            if not parsed_rows:
                status = "review"
            totals = [row for row in parsed_rows if row["is_total"]]
            # 합계가 하나 있을 때만 표 합계를 채택. 사업부/자회사/통화가 다른 표를 합산하지 않습니다.
            tables.append({"filename": filename, "table_index": index + 1, "status": status,
                           "unit": unit, "currency": currency, "context": " ".join(context_parts)[-800:],
                           "rows": parsed_rows, "summary": totals[0] if len(totals) == 1 else None,
                           "scope": "원문 표 범위; 연결/회사 전체 합계로 추정하지 않음"})
    if not tables:
        return {"status": "not_disclosed", "tables": [],
                "issues": ["지원하는 수주총액·기납품액·수주잔고 표를 찾지 못함; 원문 확인 필요"]}
    return {"status": "review" if any(t["status"] == "review" for t in tables) else "extracted",
            "tables": tables, "issues": issues}
