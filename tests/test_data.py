"""Tests for storage, validation and unit handling in WeightData."""

from __future__ import annotations

from datetime import timedelta

import pytest
from homeassistant.components.logbook import EVENT_LOGBOOK_ENTRY
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_capture_events,
)

from custom_components.weight_tracker.const import (
    DOMAIN,
    MAX_KG,
    MIN_KG,
    STORAGE_VERSION,
    UNIT_KG,
    UNIT_LB,
    UNIT_ST,
)
from custom_components.weight_tracker.data import (
    WeightData,
    format_weight,
    storage_key,
)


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
    await data.async_set_unit(UNIT_ST)

    reloaded = WeightData(hass, entry)
    await reloaded.async_load()

    assert reloaded.entries == data.entries
    assert reloaded.unit == UNIT_ST


async def test_notify_is_sent_on_change(data, hass) -> None:
    calls: list[str] = []
    async_dispatcher_connect(hass, data.signal, lambda: calls.append("update"))

    await data.async_add_entry(dt_util.now().date(), 80.0)
    await data.async_set_unit(UNIT_ST)
    await hass.async_block_till_done()

    assert len(calls) == 2


@pytest.mark.parametrize(
    ("kg", "unit", "expected"),
    [
        (82.4, UNIT_KG, "82.4 kg"),
        (82.4, UNIT_LB, "181.7 lb"),
        (82.4, UNIT_ST, "12 st 13.7 lb"),
        (63.5, UNIT_ST, "10 st 0.0 lb"),
    ],
)
def test_format_weight(kg: float, unit: str, expected: str) -> None:
    assert format_weight(kg, unit) == expected


async def test_unit_defaults_to_kg_in_a_metric_install(data) -> None:
    assert data.unit == UNIT_KG


async def test_set_unit_persists(data, hass) -> None:
    await data.async_set_unit(UNIT_LB)

    reloaded = WeightData(hass, data.entry)
    await reloaded.async_load()

    assert reloaded.unit == UNIT_LB


async def test_set_unit_rejects_unknown_values(data) -> None:
    with pytest.raises(ServiceValidationError, match="Unknown unit"):
        await data.async_set_unit("stone")
    assert data.unit == UNIT_KG


async def test_legacy_imperial_flag_migrates_to_stone(hass, entry) -> None:
    await Store(hass, STORAGE_VERSION, storage_key(entry.entry_id)).async_save(
        {"entries": {}, "imperial": True}
    )

    migrated = WeightData(hass, entry)
    await migrated.async_load()

    assert migrated.unit == UNIT_ST


async def test_removing_a_person_keeps_a_restorable_copy(hass, entry, data) -> None:
    """Deleting and re-adding the same person should bring their weigh-ins back."""
    from custom_components.weight_tracker import async_remove_entry  # noqa: PLC0415

    today = dt_util.now().date()
    await data.async_add_entry(today, 77.7)
    await data.async_set_unit(UNIT_LB)
    await async_remove_entry(hass, entry)

    readded = MockConfigEntry(
        domain=DOMAIN, title="Alice", version=2, data=dict(entry.data)
    )
    restored = WeightData(hass, readded)
    await restored.async_load()

    assert restored.entries == {today.isoformat(): 77.7}
    assert restored.unit == UNIT_LB

    # The copy is used once, and does not leak into another new entry.
    later = MockConfigEntry(
        domain=DOMAIN, title="Alice", version=2, data=dict(entry.data)
    )
    empty = WeightData(hass, later)
    await empty.async_load()
    assert empty.entries == {}


async def test_removing_a_person_without_entries_leaves_no_copy(hass, entry) -> None:
    from custom_components.weight_tracker import async_remove_entry  # noqa: PLC0415

    await async_remove_entry(hass, entry)

    readded = MockConfigEntry(
        domain=DOMAIN, title="Alice", version=2, data=dict(entry.data)
    )
    restored = WeightData(hass, readded)
    await restored.async_load()

    assert restored.entries == {}


async def test_restore_fills_empty_storage(hass, entry, data) -> None:
    await data.async_restore({"2026-01-02": 81.24, "2026-01-03": 80.9})

    reloaded = WeightData(hass, entry)
    await reloaded.async_load()

    assert reloaded.entries == {"2026-01-02": 81.24, "2026-01-03": 80.9}


async def test_restore_keeps_local_entries_and_adds_history(data) -> None:
    today = dt_util.now().date()
    await data.async_add_entry(today, 80.0)

    await data.async_restore({"2026-01-02": 81.24, today.isoformat(): 99.0})

    assert data.entries == {"2026-01-02": 81.24, today.isoformat(): 80.0}


async def test_restore_ignores_impossible_weights(data) -> None:
    await data.async_restore({"2026-01-02": 81.24, "2026-01-03": 5000.0})

    assert data.entries == {"2026-01-02": 81.24}


async def test_weigh_ins_do_not_raise_without_a_logbook(data, hass) -> None:
    """The logbook entry is best effort and must never break a save."""
    data.log_entries = True
    await data.async_add_entry(dt_util.now().date(), 80.0)
    await data.async_remove_entry(dt_util.now().date())

    assert data.entries == {}


async def test_weigh_in_appears_in_the_logbook(data, hass) -> None:
    """Sensors are filtered out of the logbook, so weigh-ins are logged explicitly."""
    hass.config.components.add("logbook")
    events = async_capture_events(hass, EVENT_LOGBOOK_ENTRY)
    today = dt_util.now().date()

    await data.async_add_entry(today, 80.0)
    await data.async_add_entry(today, 79.6)
    await data.async_remove_entry(today)
    await hass.async_block_till_done()

    assert [event.data["message"] for event in events] == [
        "80.0 kg",
        "79.6 kg (was 80.0 kg)",
        "Removed 79.6 kg",
    ]
    assert all(event.data["name"] == "Alice" for event in events)
    assert all(event.data["domain"] == "weight_tracker" for event in events)


async def test_logbook_message_uses_the_display_unit(data, hass) -> None:
    hass.config.components.add("logbook")
    await data.async_set_unit(UNIT_ST)
    events = async_capture_events(hass, EVENT_LOGBOOK_ENTRY)

    await data.async_add_entry(dt_util.now().date(), 82.4)
    await hass.async_block_till_done()

    assert events[0].data["message"] == "12 st 13.7 lb"


async def test_log_entries_option_suppresses_the_logbook(data, hass) -> None:
    hass.config.components.add("logbook")
    data.log_entries = False
    events = async_capture_events(hass, EVENT_LOGBOOK_ENTRY)

    await data.async_add_entry(dt_util.now().date(), 80.0)
    await hass.async_block_till_done()

    assert events == []


def test_export_csv_uses_kg_and_chronological_order(data) -> None:
    data.entries = {"2026-01-03": 80.125, "2026-01-02": 81.0}

    assert data.export_csv() == (
        "date,weight_kg\n"
        "2026-01-02,81.00\n"
        "2026-01-03,80.12\n"
    )


@pytest.mark.parametrize(
    ("csv_text", "expected"),
    [
        ("date,weight_kg\n2026-01-02,81.25\n", {"2026-01-02": 81.25}),
        ("date,weight_lb\n2026-01-02,180\n", {"2026-01-02": 81.65}),
        ("2026-01-02,81.25\n", {"2026-01-02": 81.25}),
    ],
)
def test_parse_csv(csv_text, expected) -> None:
    assert WeightData.parse_csv(csv_text) == expected


def test_parse_csv_rejects_invalid_rows(data) -> None:
    tomorrow = dt_util.now().date() + timedelta(days=1)

    with pytest.raises(ServiceValidationError, match="No valid weigh-ins"):
        WeightData.parse_csv(
            f"date,weight_kg\n{tomorrow.isoformat()},81\nnot-a-date,70\n"
        )


async def test_import_csv_merges_and_reports_changes(data, hass) -> None:
    today = dt_util.now().date()
    same = today - timedelta(days=1)
    new = today - timedelta(days=2)
    await data.async_add_entry(today, 80.0)
    await data.async_add_entry(same, 81.0)

    result = await data.async_import_csv(
        "date,weight_kg\n"
        f"{today.isoformat()},79.5\n"
        f"{same.isoformat()},81.0\n"
        f"{new.isoformat()},82.0\n"
    )

    assert result == {"imported": 1, "replaced": 1, "skipped": 1, "total": 3}
    assert data.entries == {
        today.isoformat(): 79.5,
        same.isoformat(): 81.0,
        new.isoformat(): 82.0,
    }

    reloaded = WeightData(hass, data.entry)
    await reloaded.async_load()
    assert reloaded.entries == data.entries


async def test_import_csv_writes_one_logbook_summary(data, hass) -> None:
    hass.config.components.add("logbook")
    events = async_capture_events(hass, EVENT_LOGBOOK_ENTRY)

    await data.async_import_csv("date,weight_kg\n2026-01-02,81.25\n")
    await hass.async_block_till_done()

    assert [event.data["message"] for event in events] == [
        "Imported 1 weigh-in(s) from CSV (1 new, 0 replaced)"
    ]
