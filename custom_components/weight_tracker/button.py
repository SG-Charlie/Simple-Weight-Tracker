"""Save button for the entry form."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import WeightConfigEntry
from .entity import WeightEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: WeightConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities([SaveButton(entry.runtime_data, entry)])


class SaveButton(WeightEntity, ButtonEntity):
    _attr_name = "Save weight"
    _attr_icon = "mdi:content-save"

    def __init__(self, data, entry) -> None:
        super().__init__(data, entry, "save")

    async def async_press(self) -> None:
        await self._data.async_save_form()
