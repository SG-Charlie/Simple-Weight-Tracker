"""Entry form inputs: kg, or stone and pounds."""

from __future__ import annotations

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import WeightConfigEntry
from .const import MAX_KG, MIN_KG
from .entity import WeightEntity

# key, name, min, max, step, unit, icon
FIELDS = (
    ("kg", "Entry kg", MIN_KG, MAX_KG, 0.1, "kg", "mdi:weight-kilogram"),
    ("stone", "Entry stone", 0, 60, 1, "st", "mdi:weight"),
    ("pounds", "Entry pounds", 0, 13.9, 0.1, "lb", "mdi:weight-pound"),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: WeightConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities(FormNumber(entry.runtime_data, entry, *f) for f in FIELDS)


class FormNumber(WeightEntity, NumberEntity):
    _attr_mode = NumberMode.BOX

    def __init__(self, data, entry, key, name, low, high, step, unit, icon) -> None:
        super().__init__(data, entry, f"entry_{key}")
        self._key = key
        self._attr_name = name
        self._attr_native_min_value = low
        self._attr_native_max_value = high
        self._attr_native_step = step
        self._attr_native_unit_of_measurement = unit
        self._attr_icon = icon

    @property
    def native_value(self) -> float:
        return getattr(self._data, f"form_{self._key}")

    async def async_set_native_value(self, value: float) -> None:
        setattr(self._data, f"form_{self._key}", value)
        self._data.async_notify()
