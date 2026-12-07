"""종목별 주가 및 밸류에이션(PER, PBR, BPS, EPS) 시세 조회 모듈."""
import re
from datetime import datetime
import httpx

_MARKET_CACHE = {}


def get_stock_market_info(stock_code: str):
    """네이버 금융 API를 통해 종목의 현재 시세 및 분기별 종가를 조회합니다."""
    if not stock_code or len(stock_code) != 6 or not stock_code.isdigit():
        return None

    now_ts = datetime.now().timestamp()
    cached = _MARKET_CACHE.get(stock_code)
    if cached and now_ts - cached["ts"] < 300:
        return cached["data"]

    data = {
        "current_price": None,
        "market_cap": None,
        "per": None,
        "pbr": None,
        "eps": None,
        "bps": None,
        "dividend_yield": None,
        "quarterly_prices": {},
    }

    headers = {"User-Agent": "Mozilla/5.0"}

    # 1. Basic API: 실시간/당일 종가 조회
    try:
        basic_url = f"https://m.stock.naver.com/api/stock/{stock_code}/basic"
        resp = httpx.get(basic_url, headers=headers, timeout=3.0)
        if resp.status_code == 200:
            b = resp.json()
            raw_close = str(b.get("closePrice", "")).replace(",", "").strip()
            if raw_close:
                data["current_price"] = float(raw_close)
    except Exception:
        pass

    # 2. Integration API: PER, PBR, BPS, EPS, 시가총액, 배당수익률
    try:
        url = f"https://m.stock.naver.com/api/stock/{stock_code}/integration"
        resp = httpx.get(url, headers=headers, timeout=3.0)
        if resp.status_code == 200:
            info = resp.json()
            for row in info.get("totalInfos", []):
                code = row.get("code")
                raw_val = str(row.get("value", "")).replace(",", "").replace("원", "").replace("배", "").replace("%", "").strip()
                if code == "marketValue":
                    data["market_cap"] = row.get("value")
                elif code == "per":
                    try:
                        data["per"] = float(raw_val)
                    except ValueError:
                        pass
                elif code == "pbr":
                    try:
                        data["pbr"] = float(raw_val)
                    except ValueError:
                        pass
                elif code == "eps":
                    try:
                        data["eps"] = float(raw_val)
                    except ValueError:
                        pass
                elif code == "bps":
                    try:
                        data["bps"] = float(raw_val)
                    except ValueError:
                        pass
                elif code == "dividendYieldRatio":
                    try:
                        data["dividend_yield"] = float(raw_val)
                    except ValueError:
                        pass
                elif code == "lastClosePrice" and data["current_price"] is None:
                    try:
                        data["current_price"] = float(raw_val)
                    except ValueError:
                        pass
            if data["per"] is None and data["current_price"] and data.get("eps") and data["eps"] > 0:
                data["per"] = round(data["current_price"] / data["eps"], 2)
            if data["pbr"] is None and data["current_price"] and data.get("bps") and data["bps"] > 0:
                data["pbr"] = round(data["current_price"] / data["bps"], 2)
    except Exception:
        pass

    # 3. Historical Monthly Chart API: 월봉 종가를 통해 과거 분기별 주가 추출
    try:
        chart_url = f"https://fchart.stock.naver.com/sise.nhn?symbol={stock_code}&timeframe=month&count=120&requestType=0"
        resp = httpx.get(chart_url, headers=headers, timeout=4.0)
        if resp.status_code == 200:
            text = resp.content.decode("euc-kr", errors="replace")
            items = re.findall(r'<item data="([^"]+)"', text)
            for line in items:
                parts = line.split("|")
                if len(parts) >= 5:
                    dt, close = parts[0], float(parts[4])
                    y, m = int(dt[:4]), int(dt[4:6])
                    q = (m - 1) // 3 + 1
                    data["quarterly_prices"][f"{y}-Q{q}"] = close
    except Exception:
        pass

    _MARKET_CACHE[stock_code] = {"ts": now_ts, "data": data}
    return data
