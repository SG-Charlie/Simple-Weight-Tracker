"""Tests for the smart-scale settle logic in ScaleListener."""

from __future__ import annotations

from datetime import timedelta

from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.weight_tracker.const import SCALE_SETTLE_SECONDS
from custom_components.weight_tracker.scale import ScaleListener

SCALE = "sensor.bathroom_scale"


async def _reading(hass, state: str, unit: str = "kg", **extra) -> None:
    """Publish a scale state and let listeners process it."""
    hass.states.async_set(SCALE, state, {"unit_of_measurement": unit, **extra})
    await hass.async_block_till_done()


def _start(hass, data) -> ScaleListener:
    data.scale_entity = SCALE
    listener = ScaleListener(hass, data)
    listener.async_start()
    return listener


async def _settle(hass, seconds: int = SCALE_SETTLE_SECONDS + 1) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=seconds))
    await hass.async_block_till_done()


async def test_settled_reading_is_saved(hass, data) -> None:
    await _reading(hass, "0.0")
    _start(hass, data)

    await _reading(hass, "82.3")
    assert data.entries == {}

    await _settle(hass)

    assert data.entries == {dt_util.now().date().isoformat(): 82.3}


async def test_last_reading_before_settling_wins(hass, data) -> None:
    await _reading(hass, "0.0")
    _start(hass, data)

    await _reading(hass, "82.0")
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=20))
    await hass.async_block_till_done()

    await _reading(hass, "82.6")
    # 20s since the first reading, only 5s since the second: not saved yet.
    await _settle(hass, seconds=5)
    assert data.entries == {}

    await _settle(hass)
    assert data.entries == {dt_util.now().date().isoformat(): 82.6}


async def test_pounds_are_converted_to_kg(hass, data) -> None:
    await _reading(hass, "0", unit="lb")
    _start(hass, data)

    await _reading(hass, "179", unit="lb")
    await _settle(hass)

    assert data.entries[dt_util.now().date().isoformat()] == 81.19


async def test_unavailable_and_non_numeric_states_are_ignored(hass, data) -> None:
    await _reading(hass, "0.0")
    _start(hass, data)

    await _reading(hass, STATE_UNAVAILABLE)
    await _reading(hass, "not a number")
    await _reading(hass, "82.0", unit="furlong")
    await _settle(hass)

    assert data.entries == {}


async def test_attribute_only_update_does_not_start_a_weigh_in(hass, data) -> None:
    await _reading(hass, "82.0")
    _start(hass, data)

    # Same reading, only an attribute changed: not a new weigh-in.
    await _reading(hass, "82.0", battery=90)
    await _settle(hass)

    assert data.entries == {}


async def test_configured_bounds_filter_readings(hass, data) -> None:
    await _reading(hass, "0.0")
    data.scale_min_kg = 70.0
    data.scale_max_kg = 90.0
    _start(hass, data)

    await _reading(hass, "60.0")
    await _settle(hass)
    assert data.entries == {}

    await _reading(hass, "80.0")
    await _settle(hass)
    assert data.entries == {dt_util.now().date().isoformat(): 80.0}


async def test_stop_cancels_pending_save(hass, data) -> None:
    await _reading(hass, "0.0")
    listener = _start(hass, data)

    await _reading(hass, "82.0")
    listener.async_stop()
    await _settle(hass)

    assert data.entries == {}
