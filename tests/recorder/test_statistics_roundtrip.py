"""The real recorder round-trip that weigh-in recovery relies on."""

from __future__ import annotations

from custom_components.weight_tracker.statistics import (
    async_import_statistics,
    async_restore_from_statistics,
)

STATISTIC_ID = "weight_tracker:alice_weight"


async def test_imported_statistics_can_be_read_back(recorder_mock, hass) -> None:
    days = {"2026-02-01": 79.5, "2026-02-02": 79.1}
    async_import_statistics(hass, STATISTIC_ID, "Alice", days)
    await recorder_mock.async_block_till_done()

    restored = await async_restore_from_statistics(hass, STATISTIC_ID)

    assert restored == days
