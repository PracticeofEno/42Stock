import logging
import re


def protect_logs():
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    previous = logging.getLogRecordFactory()
    if getattr(previous, "_redacts_dart_key", False):
        return

    def factory(*args, **kwargs):
        record = previous(*args, **kwargs)
        record.msg = re.sub(r"(?i)(crtfc_key=)[^&\s\"']+", r"\1[REDACTED]", record.getMessage())
        record.args = ()
        return record

    factory._redacts_dart_key = True
    logging.setLogRecordFactory(factory)
