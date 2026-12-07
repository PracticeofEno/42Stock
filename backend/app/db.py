from datetime import datetime, timezone

from sqlalchemy import JSON, Date, DateTime, ForeignKey, Integer, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .config import settings


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Company(Base):
    __tablename__ = "companies"
    corp_code: Mapped[str] = mapped_column(String(8), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), index=True)
    stock_code: Mapped[str] = mapped_column(String(6), index=True)
    market: Mapped[str] = mapped_column(String(1), index=True)


class Filing(Base):
    __tablename__ = "filings"
    receipt: Mapped[str] = mapped_column(String(14), primary_key=True)
    corp_code: Mapped[str] = mapped_column(ForeignKey("companies.corp_code"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    filed_on: Mapped[datetime] = mapped_column(Date, index=True)
    regular: Mapped[bool] = mapped_column(default=False)
    remarks: Mapped[str] = mapped_column(String(30), default="")
    document_path: Mapped[str | None] = mapped_column(Text)
    document_hash: Mapped[str | None] = mapped_column(String(64))
    period: Mapped[dict | None] = mapped_column(JSON)
    orders: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Statement(Base):
    __tablename__ = "statements"
    # 접수번호별 불변 스냅샷. CFS/OFS를 분리해 덮어쓰지 않습니다.
    key: Mapped[str] = mapped_column(String(30), primary_key=True)
    receipt: Mapped[str] = mapped_column(ForeignKey("filings.receipt"), index=True)
    corp_code: Mapped[str] = mapped_column(ForeignKey("companies.corp_code"), index=True)
    year: Mapped[int] = mapped_column(Integer)
    quarter: Mapped[int] = mapped_column(Integer)
    basis: Mapped[str] = mapped_column(String(3))
    metrics: Mapped[dict] = mapped_column(JSON)
    raw: Mapped[list] = mapped_column(JSON)
    issues: Mapped[list] = mapped_column(JSON)
    collected_at: Mapped[datetime] = mapped_column(DateTime, default=now)


class Job(Base):
    __tablename__ = "jobs"
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), index=True)
    payload: Mapped[dict] = mapped_column(JSON)
    state: Mapped[str] = mapped_column(String(20), default="pending", index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    available_at: Mapped[datetime] = mapped_column(DateTime, default=now, index=True)
    error: Mapped[str | None] = mapped_column(Text)


class State(Base):
    __tablename__ = "state"
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)


engine = create_engine(settings.database_url, pool_pre_ping=True)
Session = sessionmaker(engine, expire_on_commit=False)


def init_db():
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(engine)


def enqueue(session, key, kind, payload):
    if session.get(Job, key) is None:
        session.add(Job(key=key, kind=kind, payload=payload))


def put_state(session, key, value):
    record = session.get(State, key)
    if record:
        record.value = value
    else:
        session.add(State(key=key, value=value))
