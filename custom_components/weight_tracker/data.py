"""Storage and shared state for one person's Weight Tracker entry."""

from __future__ import annotations

import logging
from datetime import date
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfMass
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from .const import (
    CONF_LOG_ENTRIES,
    CONF_NAME,
    CONF_PERSON,
    CONF_SCALE,
    CONF_SCALE_MAX,
    CONF_SCALE_MIN,
    CONF_STATISTIC_ID,
    DOMAIN,
    KG_PER_LB,
    MAX_KG,
    MIN_KG,
    STORAGE_VERSION,
    UNIT_KG,
    UNIT_LB,
    UNIT_ST,
    UNITS,
)
from .statistics import async_clear_statistics, async_import_statistics

_LOGGER = logging.getLogger(__name__)


def storage_key(entry_id: str) -> str:
    return f"{DOMAIN}.{entry_id}"


def removed_storage_key(statistic_id: str) -> str:
    """Where a deleted person's history waits, so re-adding them brings it back."""
    return f"{DOMAIN}.removed.{slugify(statistic_id)}"


def format_weight(kg: float, unit: str) -> str:
    """Render a stored kg value the way this person prefers to read it."""
    if unit == UNIT_LB:
        return f"{kg / KG_PER_LB:.1f} lb"
    if unit == UNIT_ST:
        tenths = round(kg / KG_PER_LB * 10)
        stone, pounds = divmod(tenths, 140)
        return f"{stone} st {pounds / 10:.1f} lb"
    return f"{kg:.1f} kg"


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
        self.log_entries: bool = entry.options.get(CONF_LOG_ENTRIES, True)
        self._store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, storage_key(entry.entry_id)
        )
        self.entries: dict[str, float] = {}  # ISO date -> kg
        self.unit: str = UNIT_KG

    @property
    def imperial(self) -> bool:
        """Legacy flag, kept only for the storage migration."""
        return self.unit != UNIT_KG

    async def async_load(self) -> None:
        stored = await self._store.async_load() or {}
        self.entries = {str(k): float(v) for k, v in stored.get("entries", {}).items()}
        self.unit = self._stored_unit(stored)
        if not self.entries:
            await self._async_adopt_removed()

    async def _async_adopt_removed(self) -> None:
        """Restore history after the person's config entry was deleted and re-added."""
        store = Store(
            self.hass, STORAGE_VERSION, removed_storage_key(self.statistic_id)
        )
        stored = await store.async_load()
        if not stored:
            return
        entries = {
            str(k): float(v) for k, v in (stored.get("entries") or {}).items()
        }
        await store.async_remove()
        if not entries:
            return
        unit = stored.get("unit")
        if unit in UNITS:
            self.unit = unit
        self.entries = entries
        await self._async_save()
        _LOGGER.debug("Restored %s weigh-ins for %s", len(entries), self.name)

    def _stored_unit(self, stored: dict[str, Any]) -> str:
        """Pick the display unit, migrating the old imperial boolean."""
        unit = stored.get("unit")
        if unit in UNITS:
            return unit
        if "imperial" in stored:
            return UNIT_ST if stored["imperial"] else UNIT_KG
        # First run: follow Home Assistant's unit system rather than assuming kg.
        try:
            if self.hass.config.units.mass_unit == UnitOfMass.POUNDS:
                return UNIT_LB
        except AttributeError:
            pass
        return UNIT_KG

    async def _async_save(self) -> None:
        await self._store.async_save(
            {
                "entries": self.entries,
                "unit": self.unit,
                "imperial": self.imperial,
            }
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
        previous = self.entries.get(day.isoformat())
        self.entries[day.isoformat()] = kg
        await self._async_save()
        async_import_statistics(
            self.hass, self.statistic_id, self.name, {day.isoformat(): kg}
        )
        self.async_notify()
        self.async_log_weight(day, kg, previous)

    async def async_remove_entry(self, day: date) -> None:
        if day.isoformat() not in self.entries:
            raise ServiceValidationError(f"There is no entry for {day.isoformat()}")
        kg = self.entries[day.isoformat()]
        del self.entries[day.isoformat()]
        await self._async_save()
        async_clear_statistics(self.hass, self.statistic_id)
        async_import_statistics(
            self.hass, self.statistic_id, self.name, self.entries
        )
        self.async_notify()
        self.async_log_weight(day, kg, None, removed=True)

    async def async_set_unit(self, unit: str) -> None:
        if unit not in UNITS:
            raise ServiceValidationError(f"Unknown unit {unit!r}")
        if unit == self.unit:
            return
        self.unit = unit
        await self._async_save()
        self.async_notify()

    async def async_restore(self, entries: dict[str, float]) -> None:
        """Adopt entries read back from statistics without losing local data.

        Existing local entries always win; statistics only fill in dates the
        store is missing (the usual case after a person is deleted and added
        again, and a new weigh-in has already been logged).
        """
        if not entries:
            return
        merged = {
            day: round(float(kg), 2)
            for day, kg in entries.items()
            if MIN_KG <= float(kg) <= MAX_KG
        }
        merged.update(self.entries)
        if merged == self.entries:
            return
        self.entries = merged
        await self._async_save()
        self.async_notify()

    # ---- best effort logbook entries (weight has no state history there) ----

    @callback
    def async_log_weight(
        self,
        day: date,
        kg: float,
        previous: float | None,
        *,
        removed: bool = False,
    ) -> None:
        """Show weigh-ins in History and the device's Activity feed.

        Sensors with a unit of measurement are filtered out of the logbook, so
        the only way a weight change can appear there is an explicit entry.
        """
        if not self.log_entries:
            return
        if "logbook" not in self.hass.config.components:
            return
        try:
            from homeassistant.components.logbook import (  # noqa: PLC0415
                async_log_entry,
            )

            value = format_weight(kg, self.unit)
            if removed:
                message = f"Removed {value}"
            elif previous is not None:
                message = f"{value} (was {format_weight(previous, self.unit)})"
            else:
                message = value
            today = dt_util.now().date()
            if day != today:
                message = f"{message} for {day.isoformat()}"
            entity_id = er.async_get(self.hass).async_get_entity_id(
                "sensor", DOMAIN, f"{self.entry.entry_id}_weight"
            )
            async_log_entry(
                self.hass, self.name, message, domain=DOMAIN, entity_id=entity_id
            )
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Could not write weigh-in to the logbook", exc_info=True)
