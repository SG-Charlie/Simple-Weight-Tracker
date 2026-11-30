"""Shared fixtures for the Weight Tracker test suite."""

from __future__ import annotations

import logging

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.weight_tracker.const import (
    CONF_NAME,
    CONF_STATISTIC_ID,
    DOMAIN,
)
from custom_components.weight_tracker.data import WeightData

pytest_plugins = "pytest_homeassistant_custom_component"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Let Home Assistant load custom_components.weight_tracker."""
    yield


@pytest.fixture(autouse=True)
def quiet_statistics(caplog):
    """Statistics import always fails without a recorder; that is by design."""
    caplog.set_level(logging.ERROR, logger="custom_components.weight_tracker.statistics")


@pytest.fixture
def entry(hass) -> MockConfigEntry:
    """A single configured person."""
    entry = MockConfigEntry(
        domain=DOMAIN,
        title="Alice",
        version=2,
        data={
            CONF_NAME: "Alice",
            CONF_STATISTIC_ID: "weight_tracker:alice_weight",
        },
        options={},
    )
    entry.add_to_hass(hass)
    return entry


@pytest.fixture
async def data(hass, entry) -> WeightData:
    """Loaded WeightData for that person."""
    weight_data = WeightData(hass, entry)
    await weight_data.async_load()
    return weight_data
