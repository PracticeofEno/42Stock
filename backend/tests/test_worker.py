from datetime import date

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app import worker
from app.db import Base, Company, Filing, Job, Statement, enqueue


@pytest.fixture
def sessions(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(worker, "Session", factory)
    return factory


def test_same_receipt_is_idempotent_and_correction_is_separate(sessions):
    original = {"corp_code": "00126380", "corp_name": "테스트기업", "stock_code": "005930", "corp_cls": "Y",
                "rcept_no": "20260310000001", "rcept_dt": "20260310", "report_nm": "사업보고서 (2025.12)", "rm": ""}
    correction = {**original, "rcept_no": "20260311000001", "rcept_dt": "20260311", "report_nm": "[기재정정]사업보고서 (2025.12)"}
    with sessions.begin() as session:
        worker.ingest(session, [original, original, correction])
    with sessions() as session:
        assert len(list(session.scalars(select(Company)))) == 1
        assert len(list(session.scalars(select(Filing)))) == 2
        assert len(list(session.scalars(select(Job)))) == 2


def setup_financial(sessions):
    with sessions.begin() as session:
        session.add(Company(corp_code="00126380", name="테스트", stock_code="005930", market="Y"))
        session.flush()
        session.add(Filing(receipt="20260310000001", corp_code="00126380", title="사업보고서 (2025.12)",
                           filed_on=date(2026, 3, 10), regular=True,
                           period={"status": "ready", "year": 2025, "quarter": 4, "report_code": "11011"}))
    return Job(key="financial:test:CFS", kind="financial", payload={"receipt": "20260310000001", "basis": "CFS"})


def test_latest_revision_is_not_attached_to_old_receipt(sessions):
    job = setup_financial(sessions)

    class FakeDart:
        def financials(self, *args):
            return {"list": [{"rcept_no": "20260311000001", "account_id": "ifrs-full_Assets", "thstrm_amount": "100"}]}

    state, _ = worker.process_financial(FakeDart(), job)
    assert state == "superseded"
    with sessions() as session:
        assert not list(session.scalars(select(Statement)))


def test_matching_receipt_keeps_raw_and_decimal_string(sessions):
    job = setup_financial(sessions)
    data = {"rcept_no": "20260310000001", "account_id": "ifrs-full_Assets", "account_nm": "자산총계",
            "sj_div": "BS", "thstrm_amount": "9999999999999999999", "currency": "KRW"}

    class FakeDart:
        def financials(self, *args):
            return {"list": [data]}

    assert worker.process_financial(FakeDart(), job)[0] == "done"
    with sessions() as session:
        stored = session.scalar(select(Statement))
        assert stored.metrics["assets"]["value"] == "9999999999999999999"
        assert stored.raw == [data]


def test_network_failure_is_a_persisted_retry(sessions, monkeypatch):
    with sessions.begin() as session:
        enqueue(session, "live:test", "live", {"page": 1})

    def fail(*args):
        raise worker.DartError("NETWORK", "연결 실패")

    monkeypatch.setattr(worker, "process_scan", fail)
    assert worker.process_one(None)
    with sessions() as session:
        job = session.get(Job, "live:test")
        assert job.state == "retry"
        assert job.attempts == 1
        assert job.available_at > worker.now()


def test_api_quota_is_not_a_completed_job(sessions, monkeypatch):
    with sessions.begin() as session:
        enqueue(session, "live:test", "live", {"page": 1})

    def fail(*args):
        raise worker.QuotaExceeded("020", "요청 한도")

    monkeypatch.setattr(worker, "process_scan", fail)
    with pytest.raises(worker.QuotaExceeded):
        worker.process_one(None)
    with sessions() as session:
        assert session.get(Job, "live:test").state == "retry"
