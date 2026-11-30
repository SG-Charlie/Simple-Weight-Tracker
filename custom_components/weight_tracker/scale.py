"""Log weigh-ins automatically from a smart scale entity."""

from __future__ import annotations

import logging

from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import MassConverter

from . import const
from .data import WeightData

_LOGGER = logging.getLogger(__name__)

_UNIT_ALIASES = {"kgs": "kg", "lbs": "lb", "pound": "lb", "pounds": "lb", "stone": "st"}


class ScaleListener:
    """Watches one entity and saves its settled reading as today's weight."""

    def __init__(self, hass: HomeAssistant, data: WeightData) -> None:
        self.hass = hass
        self.data = data
        self.entity_id: str = data.scale_entity  # type: ignore[assignment]
        self._unsub: CALLBACK_TYPE | None = None
        self._timer: CALLBACK_TYPE | None = None
        self._pending: float | None = None
        self._stopped = False

    @callback
    def async_start(self) -> None:
        if self._stopped or self._unsub is not None:
            return
        self._unsub = async_track_state_change_event(
            self.hass, [self.entity_id], self._state_changed
        )

    @callback
    def async_stop(self) -> None:
        self._stopped = True
        if self._unsub:
            self._unsub()
            self._unsub = None
        if self._timer:
            self._timer()
            self._timer = None

    def _to_kg(self, state: State) -> float | None:
        if state.state in (STATE_UNKNOWN, STATE_UNAVAILABLE, ""):
            return None
        try:
            value = float(state.state)
        except ValueError:
            return None
        unit = str(state.attributes.get("unit_of_measurement") or "kg").strip().lower()
        unit = _UNIT_ALIASES.get(unit, unit)
        if unit != "kg":
            if unit not in MassConverter.VALID_UNITS:
                _LOGGER.warning("Ignoring %s: unsupported unit %r", self.entity_id, unit)
                return None
            value = MassConverter.convert(value, unit, "kg")
        return value

    def _acceptable(self, kg: float) -> bool:
        if not const.MIN_KG <= kg <= const.MAX_KG:
            return False
        lo, hi = self.data.scale_min_kg, self.data.scale_max_kg
        if lo is not None and kg < lo:
            return False
        if hi is not None and kg > hi:
            return False
        return True

    @callback
    def _state_changed(self, event: Event[EventStateChangedData]) -> None:
        new = event.data["new_state"]
        old = event.data["old_state"]
        if new is None:
            return
        # Attribute-only updates are not a new weigh-in.
        if old is not None and old.state == new.state:
            return
        kg = self._to_kg(new)
        if kg is None or not self._acceptable(kg):
            return
        self._pending = kg
        if self._timer:
            self._timer()
        self._timer = async_call_later(
            self.hass, const.SCALE_SETTLE_SECONDS, self._save
        )

    async def _save(self, _now) -> None:
        self._timer = None
        kg, self._pending = self._pending, None
        if kg is None:
            return
        try:
            await self.data.async_add_entry(dt_util.now().date(), kg)
        except ServiceValidationError as err:
            _LOGGER.warning("Could not save scale reading for %s: %s", self.data.name, err)
