"""Storage and shared state for one person's Weight Tracker entry."""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (
    CONF_NAME,
    CONF_PERSON,
    CONF_SCALE,
    CONF_SCALE_MAX,
    CONF_SCALE_MIN,
    CONF_STATISTIC_ID,
    DOMAIN,
    MAX_KG,
    MIN_KG,
    STORAGE_VERSION,
)
from .statistics import async_clear_statistics, async_import_statistics


def storage_key(entry_id: str) -> str:
    return f"{DOMAIN}.{entry_id}"


class WeightData:
    """Holds one person's weigh-ins (always in kg) and unit preference."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.name: str = entry.data[CONF_NAME]
        self.statistic_id: str = entry.data[CONF_STATISTIC_ID]
        self.signal = f"{DOMAIN}_update_{entry.entry_id}"
        # Optional settings, edited through "Configure"
        self.person_entity: str | None = entry.options.get(CONF_PERSON)
        self.scale_entity: str | None = entry.options.get(CONF_SCALE)
        self.scale_min_kg: float | None = entry.options.get(CONF_SCALE_MIN)
        self.scale_max_kg: float | None = entry.options.get(CONF_SCALE_MAX)
        self._store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, storage_key(entry.entry_id)
        )
        self.entries: dict[str, float] = {}  # ISO date -> kg
        self.imperial = False

    async def async_load(self) -> None:
        stored = await self._store.async_load() or {}
        self.entries = {str(k): float(v) for k, v in stored.get("entries", {}).items()}
        self.imperial = bool(stored.get("imperial", False))

    async def _async_save(self) -> None:
        await self._store.async_save(
            {"entries": self.entries, "imperial": self.imperial}
        )

    @callback
    def async_notify(self) -> None:
        async_dispatcher_send(self.hass, self.signal)

    @property
    def sorted_entries(self) -> list[list[Any]]:
        return [[d, self.entries[d]] for d in sorted(self.entries)]

    @property
    def latest(self) -> tuple[str, float] | None:
        if not self.entries:
            return None
        d = max(self.entries)
        return d, self.entries[d]

    @staticmethod
    def _validate(day: date, kg: float) -> None:
        if day > dt_util.now().date():
            raise ServiceValidationError("The date cannot be in the future")
        if not MIN_KG <= kg <= MAX_KG:
            raise ServiceValidationError(
                f"Weight must be between {MIN_KG:g} and {MAX_KG:g} kg"
            )

    async def async_add_entry(self, day: date, kg: float) -> None:
        """Add an entry, replacing any existing entry for that date."""
        self._validate(day, kg)
        kg = round(kg, 2)
        self.entries[day.isoformat()] = kg
        await self._async_save()
        async_import_statistics(
            self.hass, self.statistic_id, self.name, {day.isoformat(): kg}
        )
        self.async_notify()

    async def async_remove_entry(self, day: date) -> None:
        if day.isoformat() not in self.entries:
            raise ServiceValidationError(f"There is no entry for {day.isoformat()}")
        del self.entries[day.isoformat()]
        await self._async_save()
        async_clear_statistics(self.hass, self.statistic_id)
        async_import_statistics(
            self.hass, self.statistic_id, self.name, self.entries
        )
        self.async_notify()

    async def async_set_imperial(self, value: bool) -> None:
        self.imperial = value
        await self._async_save()
        self.async_notify()
