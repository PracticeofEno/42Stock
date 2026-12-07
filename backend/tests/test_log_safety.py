import logging

from app.log_safety import protect_logs


def test_http_urls_are_redacted_even_if_info_logging_is_enabled(caplog):
    protect_logs()
    logger = logging.getLogger("verification")
    with caplog.at_level(logging.INFO):
        logger.info("GET %s", "https://example.com/api?crtfc_key=TEST_SECRET&corp_code=00126380")
    assert "TEST_SECRET" not in caplog.text
    assert "crtfc_key=[REDACTED]" in caplog.text
