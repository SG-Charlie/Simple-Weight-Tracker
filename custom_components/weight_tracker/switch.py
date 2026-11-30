"""Unit toggle: off = kg, on = stone & pounds."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import WeightConfigEntry
from .entity import WeightEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: WeightConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities([ImperialSwitch(entry.runtime_data, entry)])


class ImperialSwitch(WeightEntity, SwitchEntity):
    _attr_name = "Imperial units"
    _attr_icon = "mdi:scale-bathroom"

    def __init__(self, data, entry) -> None:
        super().__init__(data, entry, "imperial")

    @property
    def is_on(self) -> bool:
        return self._data.imperial

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._data.async_set_imperial(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._data.async_set_imperial(False)
