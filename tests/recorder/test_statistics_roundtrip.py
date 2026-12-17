"""The real recorder round-trip that weigh-in recovery relies on."""

from __future__ import annotations

import pytest
from pytest_homeassistant_custom_component.components.recorder.common import (
    async_wait_recording_done,
)

from custom_components.weight_tracker.statistics import (
    async_import_statistics,
    async_restore_from_statistics,
)

STATISTIC_ID = "weight_tracker:alice_weight"

# Zones ahead of UTC are the ones where reading daily statistics used to land
# on the previous UTC day, so cover those as well as UTC and the Americas.
TIME_ZONES = [
    "UTC",
    "Europe/Amsterdam",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Pacific/Kiritimati",  # UTC+14
    "America/Los_Angeles",
]


@pytest.mark.parametrize("time_zone", TIME_ZONES)
async def test_imported_statistics_can_be_read_back(
    recorder_mock, hass, time_zone
) -> None:
    await hass.config.async_set_time_zone(time_zone)
    days = {"2026-02-01": 79.5, "2026-02-02": 79.1}
    async_import_statistics(hass, STATISTIC_ID, "Alice", days)
    await async_wait_recording_done(hass)

    restored = await async_restore_from_statistics(hass, STATISTIC_ID)

    assert restored == days


@pytest.mark.parametrize("time_zone", TIME_ZONES)
async def test_restoring_never_adds_weigh_ins_that_did_not_happen(
    recorder_mock, hass, data, time_zone
) -> None:
    """Every start and reload restores from statistics; it must change nothing."""
    await hass.config.async_set_time_zone(time_zone)
    days = {"2026-02-01": 79.5, "2026-02-02": 79.1}
    data.entries = dict(days)
    async_import_statistics(hass, data.statistic_id, "Alice", data.entries)
    await async_wait_recording_done(hass)

    for _ in range(3):  # three restarts
        await data.async_restore(
            await async_restore_from_statistics(hass, data.statistic_id)
        )
        async_import_statistics(hass, data.statistic_id, "Alice", data.entries)
        await async_wait_recording_done(hass)

    assert data.entries == days
