"""Tests for reading weigh-ins back out of long-term statistics."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Any

from custom_components.weight_tracker.statistics import (
    async_restore_from_statistics,
    entries_from_statistics,
)

STATISTIC_ID = "weight_tracker:alice_weight"


def _start(day: date) -> float:
    """Home Assistant reports statistics starts as Unix seconds."""
    return datetime(day.year, day.month, day.day, 12, tzinfo=UTC).timestamp()


def test_entries_from_statistics_uses_daily_means() -> None:
    rows = [
        {"start": _start(date(2026, 1, 2)), "mean": 81.24},
        {"start": _start(date(2026, 1, 3)), "mean": 5000.0},
        {"start": _start(date(2026, 1, 4)), "mean": None},
        {"start": None, "mean": 80.0},
    ]

    assert entries_from_statistics(rows) == {"2026-01-02": 81.24}


def test_entries_from_statistics_accepts_milliseconds() -> None:
    """Some statistics APIs report milliseconds instead of seconds."""
    rows = [{"start": _start(date(2026, 1, 2)) * 1000, "mean": 81.24}]

    assert entries_from_statistics(rows) == {"2026-01-02": 81.24}


def test_entries_from_statistics_accepts_datetimes() -> None:
    """Some callers pass datetimes directly instead of timestamps."""
    rows = [{"start": datetime(2026, 1, 2, 12, tzinfo=UTC), "mean": 81.24}]

    assert entries_from_statistics(rows) == {"2026-01-02": 81.24}


async def test_restore_from_statistics_queries_the_recorder(hass, monkeypatch) -> None:
    rows: dict[str, list[dict[str, Any]]] = {
        STATISTIC_ID: [
            {"start": _start(date(2026, 2, 1)), "mean": 79.5},
            {"start": _start(date(2026, 2, 2)), "mean": 79.1},
        ]
    }
    calls: list[dict[str, Any]] = []

    def fake_statistics(hass, start, end, **kwargs):
        calls.append(kwargs)
        return rows

    class FakeRecorder:
        async def async_add_executor_job(self, target, *args):
            return target(*args)

    hass.config.components.add("recorder")
    monkeypatch.setattr(
        "homeassistant.components.recorder.get_instance",
        lambda _hass: FakeRecorder(),
    )
    monkeypatch.setattr(
        "homeassistant.components.recorder.statistics.statistics_during_period",
        fake_statistics,
    )

    restored = await async_restore_from_statistics(hass, STATISTIC_ID)

    assert restored == {"2026-02-01": 79.5, "2026-02-02": 79.1}
    assert calls[0]["statistic_ids"] == {STATISTIC_ID}
    assert calls[0]["period"] == "hour"


async def test_restore_from_statistics_without_a_recorder(hass) -> None:
    assert await async_restore_from_statistics(hass, STATISTIC_ID) == {}
