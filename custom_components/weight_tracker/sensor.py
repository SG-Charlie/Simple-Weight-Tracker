"""Weight sensors: latest weight and time since the last weigh-in."""

from __future__ import annotations

from datetime import date as date_type
from datetime import datetime
from typing import Any

import voluptuous as vol
from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.const import UnitOfMass
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.entity_platform import (
    AddEntitiesCallback,
    async_get_current_platform,
)
from homeassistant.helpers.event import async_track_time_change
from homeassistant.util import dt as dt_util

from . import WeightConfigEntry
from .const import KG_PER_LB, UNITS
from .entity import WeightEntity

ADD_ENTRY_SCHEMA = {
    vol.Optional("date"): cv.date,
    vol.Optional("weight_kg"): vol.Coerce(float),
    vol.Optional("weight_lb"): vol.Coerce(float),
    vol.Optional("stone"): vol.All(vol.Coerce(float), vol.Range(min=0)),
    vol.Optional("pounds"): vol.All(vol.Coerce(float), vol.Range(min=0)),
}
REMOVE_ENTRY_SCHEMA = {vol.Required("date"): cv.date}
SET_UNIT_SCHEMA = {vol.Required("unit"): vol.In(UNITS)}


async def async_setup_entry(
    hass: HomeAssistant,
    entry: WeightConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    async_add_entities(
        [
            WeightSensor(entry.runtime_data, entry),
            DaysSinceWeighInSensor(entry.runtime_data, entry),
        ]
    )

    platform = async_get_current_platform()
    platform.async_register_entity_service("add_entry", ADD_ENTRY_SCHEMA, "async_add_entry")
    platform.async_register_entity_service(
        "remove_entry", REMOVE_ENTRY_SCHEMA, "async_remove_entry"
    )
    platform.async_register_entity_service("set_unit", SET_UNIT_SCHEMA, "async_set_unit")


class WeightSensor(WeightEntity, SensorEntity):
    _attr_name = "Weight"
    _attr_device_class = SensorDeviceClass.WEIGHT
    _attr_native_unit_of_measurement = UnitOfMass.KILOGRAMS
    _attr_suggested_display_precision = 1
    # The history attribute is big, so keep it out of the recorder database.
    _unrecorded_attributes = frozenset({"entries"})

    def __init__(self, data, entry) -> None:
        super().__init__(data, entry, "weight")

    @property
    def native_value(self) -> float | None:
        latest = self._data.latest
        return latest[1] if latest else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        latest = self._data.latest
        return {
            "person": self._data.name,
            "person_entity": self._data.person_entity,
            "scale_entity": self._data.scale_entity,
            "unit": self._data.unit,
            "last_entry_date": latest[0] if latest else None,
            "entries": self._data.sorted_entries,
        }

    # ---- entity services (weight_tracker.add_entry / remove_entry / set_unit) ----

    async def async_add_entry(
        self,
        date: date_type | None = None,
        weight_kg: float | None = None,
        weight_lb: float | None = None,
        stone: float | None = None,
        pounds: float | None = None,
    ) -> None:
        day = date or dt_util.now().date()
        given = [
            weight_kg is not None,
            weight_lb is not None,
            stone is not None or pounds is not None,
        ]
        if sum(given) > 1:
            raise ServiceValidationError(
                "Use one of weight_kg, weight_lb, or stone/pounds, not several"
            )
        if weight_kg is not None:
            kg = weight_kg
        elif weight_lb is not None:
            kg = weight_lb * KG_PER_LB
        elif stone is not None or pounds is not None:
            kg = ((stone or 0) * 14 + (pounds or 0)) * KG_PER_LB
        else:
            raise ServiceValidationError(
                "Provide weight_kg, weight_lb, or stone and/or pounds"
            )
        await self._data.async_add_entry(day, kg)

    async def async_remove_entry(self, date: date_type) -> None:
        await self._data.async_remove_entry(date)

    async def async_set_unit(self, unit: str) -> None:
        await self._data.async_set_unit(unit)


class DaysSinceWeighInSensor(WeightEntity, SensorEntity):
    """Days since this person's last weigh-in, for reminder automations."""

    _attr_name = "Days since weigh-in"
    _attr_native_unit_of_measurement = "d"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 0

    def __init__(self, data, entry) -> None:
        super().__init__(data, entry, "days_since_weigh_in")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        # Recalculate at local midnight so the count does not go stale.
        self.async_on_remove(
            async_track_time_change(
                self.hass, self._async_midnight, hour=0, minute=0, second=0
            )
        )

    async def _async_midnight(self, _now: datetime) -> None:
        self.async_write_ha_state()

    @property
    def native_value(self) -> int | None:
        latest = self._data.latest
        if latest is None:
            return None
        day = date_type.fromisoformat(latest[0])
        delta = dt_util.now().date() - day
        return max(0, delta.days)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        latest = self._data.latest
        return {
            "person": self._data.name,
            "last_weigh_in": latest[0] if latest else None,
            "last_weight_kg": latest[1] if latest else None,
        }
