"""Entry form date (defaults to today; change it to log a missed day)."""

from __future__ import annotations

from datetime import date

from homeassistant.components.date import DateEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_change

from . import WeightConfigEntry
from .entity import WeightEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: WeightConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities([EntryDate(entry.runtime_data, entry)])


class EntryDate(WeightEntity, DateEntity):
    _attr_name = "Entry date"
    _attr_icon = "mdi:calendar"

    def __init__(self, data, entry) -> None:
        super().__init__(data, entry, "entry_date")

    @property
    def native_value(self) -> date:
        return self._data.entry_date

    async def async_set_value(self, value: date) -> None:
        self._data.form_date = value
        self._data.async_notify()

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()

        @callback
        def _midnight(_now) -> None:
            self.async_write_ha_state()

        # When the date is "today", keep it correct across midnight.
        self.async_on_remove(
            async_track_time_change(self.hass, _midnight, hour=0, minute=0, second=5)
        )
