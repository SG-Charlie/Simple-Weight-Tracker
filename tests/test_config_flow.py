"""Tests for the config and options flows."""

from __future__ import annotations

from homeassistant import config_entries
from homeassistant.data_entry_flow import FlowResultType

from custom_components.weight_tracker.const import (
    CONF_LOG_ENTRIES,
    CONF_NAME,
    CONF_PERSON,
    CONF_SCALE_MAX,
    CONF_SCALE_MIN,
    CONF_STATISTIC_ID,
    DOMAIN,
)


async def _start_user_flow(hass, user_input: dict | None = None):
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    if user_input is None:
        return result
    return await hass.config_entries.flow.async_configure(
        result["flow_id"], user_input
    )


async def test_user_flow_creates_entry(hass) -> None:
    result = await _start_user_flow(hass, {CONF_NAME: "Alice"})

    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Alice"
    assert result["data"] == {
        CONF_NAME: "Alice",
        CONF_STATISTIC_ID: "weight_tracker:alice_weight",
    }
    assert result["result"].unique_id == "alice"


async def test_person_selector_comes_before_name(hass) -> None:
    """The person picker is the main choice; the name is the optional extra."""
    result = await _start_user_flow(hass)

    keys = [key.schema for key in result["data_schema"].schema]
    assert keys == [CONF_PERSON, CONF_NAME, "scale_entity"]


async def test_name_falls_back_to_person(hass) -> None:
    hass.states.async_set(
        "person.bob", "home", {"friendly_name": "Bob De Vries"}
    )

    result = await _start_user_flow(hass, {CONF_PERSON: "person.bob"})

    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Bob De Vries"
    assert result["result"].unique_id == "bob_de_vries"


async def test_missing_name_and_person_is_an_error(hass) -> None:
    result = await _start_user_flow(hass, {})

    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "name_required"}


async def test_duplicate_person_aborts(hass) -> None:
    await _start_user_flow(hass, {CONF_NAME: "Alice"})

    result = await _start_user_flow(hass, {CONF_NAME: "Alice"})

    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "already_configured"


async def test_options_flow_rejects_inverted_bounds(hass, entry) -> None:
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM

    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {CONF_SCALE_MIN: 90.0, CONF_SCALE_MAX: 80.0},
    )

    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "bounds_order"}


async def test_options_flow_saves_settings(hass, entry) -> None:
    result = await hass.config_entries.options.async_init(entry.entry_id)

    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {CONF_SCALE_MIN: 60.0, CONF_SCALE_MAX: 90.0},
    )

    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert entry.options == {
        CONF_SCALE_MIN: 60.0,
        CONF_SCALE_MAX: 90.0,
        CONF_LOG_ENTRIES: True,
    }
