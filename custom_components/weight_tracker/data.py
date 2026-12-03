"""Storage and shared state for one person's Weight Tracker entry."""

from __future__ import annotations

import csv
import io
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

    def export_csv(self) -> str:
        """Return this person's weigh-ins as CSV (date, weight_kg)."""
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(["date", "weight_kg"])
        for day, kg in sorted(self.entries.items()):
            writer.writerow([day, f"{kg:.2f}"])
        return buf.getvalue()

    @staticmethod
    def parse_csv(text: str) -> dict[str, float]:
        """Parse CSV weigh-ins into dated kg values.

        Accepts a header containing a date column and one weight column named
        weight_kg, weight_lb, or weight. weight/weight_lb are treated as kg/lb
        respectively; a plain "weight" column is interpreted as kg.
        """
        if text is None or not str(text).strip():
            raise ServiceValidationError("CSV is empty")
        rows = list(csv.reader(io.StringIO(str(text))))
        rows = [row for row in rows if any(cell.strip() for cell in row)]
        if not rows:
            raise ServiceValidationError("CSV is empty")

        header = [cell.strip().lstrip("\ufeff").lower() for cell in rows[0]]
        has_header = "date" in header
        if has_header:
            data_rows = rows[1:]
            date_idx = header.index("date")
            if "weight_kg" in header:
                weight_idx = header.index("weight_kg")
                unit = UNIT_KG
            elif "weight_lb" in header:
                weight_idx = header.index("weight_lb")
                unit = UNIT_LB
            elif "weight" in header:
                weight_idx = header.index("weight")
                unit = UNIT_KG
            else:
                raise ServiceValidationError(
                    "CSV must include a weight_kg, weight_lb, or weight column"
                )
        else:
            data_rows = rows
            if len(rows[0]) < 2:
                raise ServiceValidationError(
                    "CSV rows must be: date,weight_kg (or include a header)"
                )
            date_idx, weight_idx = 0, 1
            unit = UNIT_KG

        parsed: dict[str, float] = {}
        errors: list[str] = []
        for i, row in enumerate(data_rows, start=2 if has_header else 1):
            if max(date_idx, weight_idx) >= len(row):
                errors.append(f"row {i}: missing columns")
                continue
            raw_date = row[date_idx].strip()
            raw_weight = row[weight_idx].strip()
            if not raw_date and not raw_weight:
                continue
            try:
                day = date.fromisoformat(raw_date)
            except ValueError:
                errors.append(f"row {i}: invalid date {raw_date!r}")
                continue
            try:
                value = float(raw_weight)
            except ValueError:
                errors.append(f"row {i}: invalid weight {raw_weight!r}")
                continue
            kg = value * KG_PER_LB if unit == UNIT_LB else value
            kg = round(kg, 2)
            if day > dt_util.now().date() or not MIN_KG <= kg <= MAX_KG:
                errors.append(f"row {i}: weight/date out of range")
                continue
            parsed[day.isoformat()] = kg

        if not parsed:
            detail = f": {'; '.join(errors[:3])}" if errors else ""
            raise ServiceValidationError(f"No valid weigh-ins found in CSV{detail}")
        return parsed

    async def async_import_csv(self, csv_text: str) -> dict[str, int]:
        """Merge CSV entries into this person's history.

        Imported values win on matching dates. Everything is saved and written
        to statistics once, with one best-effort logbook summary.
        """
        parsed = self.parse_csv(csv_text)
        imported = 0
        replaced = 0
        for day, kg in parsed.items():
            previous = self.entries.get(day)
            if previous == kg:
                continue
            if previous is None:
                imported += 1
            else:
                replaced += 1
            self.entries[day] = kg

        if imported or replaced:
            await self._async_save()
            async_import_statistics(self.hass, self.statistic_id, self.name, parsed)
            self.async_notify()
            self.async_log_import(imported, replaced)

        return {
            "imported": imported,
            "replaced": replaced,
            "skipped": len(parsed) - imported - replaced,
            "total": len(self.entries),
        }

    # ---- best effort logbook entries (weight has no state history there) ----

    @callback
    def async_log_import(self, imported: int, replaced: int) -> None:
        """Show one CSV import summary in the logbook."""
        if not self.log_entries or "logbook" not in self.hass.config.components:
            return
        try:
            from homeassistant.components.logbook import (  # noqa: PLC0415
                async_log_entry,
            )

            entity_id = er.async_get(self.hass).async_get_entity_id(
                "sensor", DOMAIN, f"{self.entry.entry_id}_weight"
            )
            async_log_entry(
                self.hass,
                self.name,
                f"Imported {imported + replaced} weigh-in(s) from CSV "
                f"({imported} new, {replaced} replaced)",
                domain=DOMAIN,
                entity_id=entity_id,
            )
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Could not write CSV import to the logbook", exc_info=True)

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
