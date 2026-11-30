"""Best-effort import of entries into Home Assistant long-term statistics.

Failures here are logged and never break the integration: the sensor and
dashboard card work from the integration's own storage regardless.
"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime

from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN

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
