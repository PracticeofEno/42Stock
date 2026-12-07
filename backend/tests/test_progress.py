from datetime import date

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base, Job
from app.progress import history_progress, progress_snapshot


def test_history_counts_only_finished_search_windows():
    cursor = {"start": "2026-07-10", "end": "2026-10-07", "page": 5, "total_pages": 20}
    result = history_progress(cursor, "2026-10-07", 2015)
    assert result["completed_windows"] == 0
    assert result["search_percent"] == 0
    result = history_progress({"end": "2026-07-09", "page": 1}, "2026-10-07", 2015)
    assert result["completed_windows"] == 1
    assert result["search_percent"] < 3
    result = history_progress({"end": "2014-12-31", "done": True}, "2026-10-07", 2015)
    assert result["completed_windows"] == result["total_windows"]
    assert result["search_percent"] == 100


def test_stopped_worker_does_not_appear_to_process_stale_job():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine)
    with factory.begin() as session:
        session.add(Job(key="history:test", kind="history", state="running", payload={"market": "Y", "page": 1}))
    summary = {"configured": True, "worker_running": False, "quota": {"date": date(2020, 1, 1).isoformat(), "count": 18000}}
    with factory() as session:
        result = progress_snapshot(session, summary)
    assert result["phase"] == "stopped"
    assert result["quota"]["count"] == 0
