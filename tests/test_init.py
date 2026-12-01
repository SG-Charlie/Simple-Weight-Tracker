"""Tests for entry setup, cleanup and restoring a removed person."""

from __future__ import annotations

from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from custom_components.weight_tracker.const import CONF_NAME, DOMAIN


async def test_setup_prunes_the_old_imperial_switch(hass, entry) -> None:
    """Units moved to the card, so the old switch entity must disappear."""
    registry = er.async_get(hass)
    old = registry.async_get_or_create(
        "switch",
        DOMAIN,
        f"{entry.entry_id}_imperial",
        config_entry=entry,
        suggested_object_id="alice_imperial_units",
    )

    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    assert registry.async_get(old.entity_id) is None
    assert hass.states.get("sensor.alice_weight") is not None


async def test_readding_a_removed_person_restores_history(hass, entry) -> None:
    """Deleting a person and adding them again keeps their weigh-ins."""
    today = dt_util.now().date()
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.services.async_call(
        DOMAIN,
        "add_entry",
        {"weight_kg": 82.4},
        target={"entity_id": "sensor.alice_weight"},
        blocking=True,
    )

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.config_entries.async_remove(entry.entry_id)
    assert hass.config_entries.async_get_entry(entry.entry_id) is None

    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_NAME: "Alice"}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    readded = result["result"]
    # A flow-created entry is set up automatically.
    await hass.async_block_till_done()
    assert readded.state is ConfigEntryState.LOADED

    state = hass.states.get("sensor.alice_weight")
    assert state is not None
    assert state.state == "82.4"
    assert state.attributes["entries"] == [[today.isoformat(), 82.4]]
