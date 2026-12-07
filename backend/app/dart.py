import io
import time
import zipfile
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
from defusedxml.ElementTree import fromstring

from .config import settings
from .db import Session, State, put_state


class DartError(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(f"DART {code}: {message}")


class QuotaExceeded(DartError):
    pass


class Dart:
    def __init__(self, client=None):
        # 외부 예외에는 요청 URL(인증키)이 포함될 수 있으므로 원문을 로그로 출력하지 않습니다.
        self.client = client or httpx.Client(base_url="https://opendart.fss.or.kr/api/", timeout=60)
        self.last_request = 0.0

    def request(self, endpoint, **params):
        key = settings.dart_api_key.get_secret_value()
        if not key:
            raise DartError("010", "DART_API_KEY를 .env에 설정하세요")
        today = datetime.now(ZoneInfo("Asia/Seoul")).date().isoformat()
        with Session.begin() as session:
            usage = session.get(State, "quota")
            count = usage.value.get("count", 0) if usage and usage.value.get("date") == today else 0
            if count >= settings.dart_daily_budget:
                raise QuotaExceeded("020", "설정한 일일 호출 예산을 사용했습니다")
            put_state(session, "quota", {"date": today, "count": count + 1})
        delay = settings.dart_request_interval - (time.monotonic() - self.last_request)
        if delay > 0:
            time.sleep(delay)
        self.last_request = time.monotonic()
        try:
            response = self.client.get(endpoint, params={"crtfc_key": key, **params})
            response.raise_for_status()
        except httpx.HTTPError:
            raise DartError("NETWORK", "DART 연결 실패; 재시도 예정") from None
        body = response.content
        if body.startswith(b"PK"):
            return body
        try:
            result = response.json()
        except ValueError:
            try:
                root = fromstring(body)
                result = {"status": root.findtext("status"), "message": root.findtext("message")}
            except Exception:
                raise DartError("FORMAT", "예상하지 못한 DART 응답") from None
        code = result.get("status")
        if code == "020":
            with Session.begin() as session:
                put_state(session, "quota", {"date": today, "count": settings.dart_daily_budget})
            raise QuotaExceeded(code, "OpenDART 요청 한도에 도달했습니다")
        if code not in ("000", "013", "014"):
            raise DartError(code, result.get("message", "응답 오류"))
        return result

    def filings(self, start, end, market, page=1, regular=False):
        params = dict(bgn_de=start.strftime("%Y%m%d"), end_de=end.strftime("%Y%m%d"),
                      corp_cls=market, page_no=page, page_count=100, sort="date", sort_mth="asc",
                      last_reprt_at="N")
        if regular:
            params["pblntf_ty"] = "A"
        return self.request("list.json", **params)

    def document(self, receipt):
        result = self.request("document.xml", rcept_no=receipt)
        if isinstance(result, dict):
            raise DartError(result["status"], "공시 원문이 아직 제공되지 않습니다")
        return result

    def financials(self, corp_code, year, report_code, basis):
        return self.request("fnlttSinglAcntAll.json", corp_code=corp_code, bsns_year=year,
                            reprt_code=report_code, fs_div=basis)


def document_texts(archive):
    # 압축파일을 임의 경로에 풀지 않습니다. 본문 XML만 메모리에서 읽습니다.
    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        members = [entry for entry in zf.infolist() if entry.filename.lower().endswith(".xml")]
        if sum(member.file_size for member in members) > 150_000_000:
            raise DartError("SIZE", "공시 압축 해제 크기가 제한을 초과했습니다")
        if not members:
            raise DartError("FORMAT", "공시 ZIP에 XML 본문이 없습니다")
        texts = []
        for member in members:
            raw = zf.read(member)
            for encoding in ("utf-8-sig", "cp949"):
                try:
                    texts.append((member.filename, raw.decode(encoding)))
                    break
                except UnicodeDecodeError:
                    continue
            else:
                raise DartError("ENCODING", "공시 XML 문자 인코딩을 확인해야 합니다")
        return texts
