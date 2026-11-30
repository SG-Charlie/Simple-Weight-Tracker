"""Tests for storage, validation and unit handling in WeightData."""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util

from custom_components.weight_tracker.const import MAX_KG, MIN_KG
from custom_components.weight_tracker.data import WeightData


async def test_add_entry_stores_rounded_value(data) -> None:
    await data.async_add_entry(dt_util.now().date(), 81.237)

    assert data.entries == {dt_util.now().date().isoformat(): 81.24}
    assert data.latest == (dt_util.now().date().isoformat(), 81.24)


async def test_add_entry_rejects_future_date(data) -> None:
    tomorrow = dt_util.now().date() + timedelta(days=1)
    with pytest.raises(ServiceValidationError, match="future"):
        await data.async_add_entry(tomorrow, 80.0)
    assert data.entries == {}


@pytest.mark.parametrize("kg", [MIN_KG - 0.1, MAX_KG + 0.1])
async def test_add_entry_rejects_out_of_range(data, kg: float) -> None:
    with pytest.raises(ServiceValidationError, match="between"):
        await data.async_add_entry(dt_util.now().date(), kg)
    assert data.entries == {}


async def test_same_date_replaces_existing_entry(data) -> None:
    today = dt_util.now().date()
    await data.async_add_entry(today, 80.0)
    await data.async_add_entry(today, 79.4)

    assert data.entries == {today.isoformat(): 79.4}


async def test_remove_entry_deletes_and_rejects_unknown_date(data) -> None:
    today = dt_util.now().date()
    await data.async_add_entry(today, 80.0)
    await data.async_remove_entry(today)
    assert data.entries == {}

    with pytest.raises(ServiceValidationError, match="no entry"):
        await data.async_remove_entry(today)


async def test_sorted_entries_is_chronological(data) -> None:
    today = dt_util.now().date()
    await data.async_add_entry(today, 80.0)
    await data.async_add_entry(today - timedelta(days=2), 82.0)
    await data.async_add_entry(today - timedelta(days=1), 81.0)

    assert [day for day, _kg in data.sorted_entries] == [
        (today - timedelta(days=2)).isoformat(),
        (today - timedelta(days=1)).isoformat(),
        today.isoformat(),
    ]


async def test_entries_and_unit_survive_reload(hass, entry, data) -> None:
    await data.async_add_entry(dt_util.now().date(), 77.7)
    await data.async_set_imperial(True)

    reloaded = WeightData(hass, entry)
    await reloaded.async_load()

    assert reloaded.entries == data.entries
    assert reloaded.imperial is True


async def test_notify_is_sent_on_change(data, hass) -> None:
    calls: list[str] = []
    async_dispatcher_connect(hass, data.signal, lambda: calls.append("update"))

    await data.async_add_entry(dt_util.now().date(), 80.0)
    await data.async_set_imperial(True)
    await hass.async_block_till_done()

    assert len(calls) == 2
