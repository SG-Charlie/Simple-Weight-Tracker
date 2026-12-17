"""Best-effort import of entries into Home Assistant long-term statistics.

Failures here are logged and never break the integration: the sensor and
dashboard card work from the integration's own storage regardless.
"""

from __future__ import annotations

import inspect
import logging
from datetime import UTC, date, datetime

from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN, MAX_KG, MIN_KG

_LOGGER = logging.getLogger(__name__)


@callback
def async_import_statistics(
    hass: HomeAssistant, statistic_id: str, name: str, entries: dict[str, float]
) -> None:
    """Write (or overwrite) one statistics point per dated entry."""
    if not entries:
        return
    try:
        from homeassistant.components.recorder.models import (  # noqa: PLC0415
            StatisticData,
            StatisticMetaData,
        )
        from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
            async_add_external_statistics,
        )

        fields = StatisticMetaData.__annotations__
        candidates: dict = {
            "has_sum": False,
            "name": f"{name} weight",
            "source": DOMAIN,
            "statistic_id": statistic_id,
            "unit_of_measurement": "kg",
            "unit_class": "mass",
        }
        if "mean_type" in fields:
            from homeassistant.components.recorder.models import (  # noqa: PLC0415
                StatisticMeanType,
            )

            candidates["mean_type"] = StatisticMeanType.ARITHMETIC
        else:
            candidates["has_mean"] = True
        metadata = {k: v for k, v in candidates.items() if k in fields}

        stats = []
        for iso, kg in sorted(entries.items()):
            day = date.fromisoformat(iso)
            # Midday UTC: always on the hour, and on the right local day
            # for practically every timezone.
            start = datetime(day.year, day.month, day.day, 12, tzinfo=UTC)
            stats.append(StatisticData(start=start, mean=kg, min=kg, max=kg))

        async_add_external_statistics(hass, metadata, stats)
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Could not import weight statistics", exc_info=True)


@callback
def async_clear_statistics(hass: HomeAssistant, statistic_id: str) -> None:
    """Remove imported statistics (before a full re-import, or on removal)."""
    try:
        from homeassistant.components.recorder import get_instance  # noqa: PLC0415

        get_instance(hass).async_clear_statistics([statistic_id])
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Could not clear weight statistics", exc_info=True)


def entries_from_statistics(rows: list[dict]) -> dict[str, float]:
    """Turn hourly statistics rows into dated weigh-ins.

    Entries are written at 12:00 UTC and read back with the ``hour`` period,
    so ``start`` is that exact moment and its UTC date is the weigh-in date
    in every time zone. (The ``day`` period reports local midnight, which
    is the previous UTC day east of Greenwich.)

    ``statistics_during_period`` reports ``start`` as a Unix timestamp in
    seconds; older/other APIs sometimes use milliseconds, so accept both.
    """
    entries: dict[str, float] = {}
    for row in rows:
        mean = row.get("mean")
        start = row.get("start")
        if mean is None or start is None:
            continue
        try:
            if isinstance(start, datetime):
                day = start.astimezone(UTC).date()
            else:
                stamp = float(start)
                if stamp > 100_000_000_000:  # milliseconds
                    stamp /= 1000
                day = datetime.fromtimestamp(stamp, UTC).date()
            kg = round(float(mean), 2)
        except (TypeError, ValueError, OSError):
            continue
        if MIN_KG <= kg <= MAX_KG:
            entries[day.isoformat()] = kg
    return entries


async def async_restore_from_statistics(
    hass: HomeAssistant, statistic_id: str
) -> dict[str, float]:
    """Read a person's weigh-ins back from long-term statistics.

    Used to fill in history the integration's own store is missing: deleting
    a person used to lose their entries while Home Assistant kept the
    statistics.
    """
    if "recorder" not in hass.config.components:
        return {}
    try:
        from homeassistant.components.recorder import get_instance  # noqa: PLC0415
        from homeassistant.components.recorder.statistics import (  # noqa: PLC0415
            statistics_during_period,
        )

        kwargs: dict = {
            "statistic_ids": {statistic_id},
            "period": "hour",
            "types": {"mean"},
        }
        # "units" was added to the API after the other arguments.
        if "units" in inspect.signature(statistics_during_period).parameters:
            kwargs["units"] = None
        recorder = get_instance(hass)
        rows = await recorder.async_add_executor_job(
            lambda: statistics_during_period(
                hass, datetime(2000, 1, 1, tzinfo=UTC), None, **kwargs
            )
        )
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Could not read weight statistics", exc_info=True)
        return {}
    entries = entries_from_statistics(rows.get(statistic_id, []))
    if entries:
        _LOGGER.info("Recovered %s weigh-ins from statistics", len(entries))
    return entries
