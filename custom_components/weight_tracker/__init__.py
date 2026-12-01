"""Weight Tracker: log weigh-ins (including backdated ones) and chart them."""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from .const import CONF_NAME, CONF_STATISTIC_ID, DOMAIN, STORAGE_VERSION
from .data import WeightData, removed_storage_key, storage_key
from .scale import ScaleListener
from .statistics import (
    async_import_statistics,
    async_restore_from_statistics,
)

_LOGGER = logging.getLogger(__name__)

CARD_URL = f"/{DOMAIN}_static/weight-tracker-card.js"
CARD_FILE = Path(__file__).parent / "frontend" / "weight-tracker-card.js"

PLATFORMS = [Platform.SENSOR]
# Form helper entities from version 1; the dashboard card replaces them.
# The platform modules are gone, but existing installs still have the old
# registry entries, so they are pruned on setup. The same goes for the old
# "Imperial units" switch: units now live in the card.
OBSOLETE_DOMAINS = {"number", "date", "button", "switch"}

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type WeightConfigEntry = ConfigEntry[WeightData]


async def _async_register_card(hass: HomeAssistant) -> None:
    """Serve the dashboard card and load it in the frontend automatically."""
    http = getattr(hass, "http", None)
    if http is None:
        return
    try:
        version = await hass.async_add_executor_job(
            lambda: int(CARD_FILE.stat().st_mtime)
        )
        await http.async_register_static_paths(
            [StaticPathConfig(CARD_URL, str(CARD_FILE), cache_headers=False)]
        )
        from homeassistant.components.frontend import (  # noqa: PLC0415
            add_extra_js_url,
        )

        add_extra_js_url(hass, f"{CARD_URL}?v={version}")
    except Exception:  # noqa: BLE001
        _LOGGER.warning("Could not register the Simple Weight Tracker card", exc_info=True)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    await _async_register_card(hass)
    return True


async def async_migrate_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Version 1 was a single shared tracker: it becomes the first person."""
    if entry.version == 1:
        legacy = Store(hass, STORAGE_VERSION, DOMAIN)
        stored = await legacy.async_load()
        if stored:
            await Store(hass, STORAGE_VERSION, storage_key(entry.entry_id)).async_save(
                stored
            )
        hass.config_entries.async_update_entry(
            entry,
            data={CONF_NAME: entry.title, CONF_STATISTIC_ID: f"{DOMAIN}:weight"},
            unique_id=slugify(entry.title) or None,
            version=2,
        )
        if stored:
            await legacy.async_remove()
    return True


async def async_setup_entry(hass: HomeAssistant, entry: WeightConfigEntry) -> bool:
    data = WeightData(hass, entry)
    await data.async_load()
    entry.runtime_data = data

    registry = er.async_get(hass)
    for ent in er.async_entries_for_config_entry(registry, entry.entry_id):
        if ent.domain in OBSOLETE_DOMAINS:
            registry.async_remove(ent.entity_id)

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    if data.scale_entity:
        listener = ScaleListener(hass, data)
        entry.async_on_unload(listener.async_stop)
        # Only start once Home Assistant is up, so restored sensor states at
        # startup are never mistaken for a new weigh-in.
        async_at_started(hass, lambda _hass: listener.async_start())

    entry.async_on_unload(entry.add_update_listener(_async_options_updated))

    # Once Home Assistant has started (the recorder is up), make sure the
    # long-term statistics match what is stored.
    async def async_started(_hass: HomeAssistant) -> None:
        # The statistics can outlive a deleted person's own storage, so use
        # them to fill in any history the store is missing (for example after
        # the person was removed and added again). Local entries always win.
        await data.async_restore(
            await async_restore_from_statistics(hass, data.statistic_id)
        )
        async_import_statistics(hass, data.statistic_id, data.name, data.entries)

    async_at_started(hass, async_started)
    return True


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: WeightConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Keep a copy of the history, so re-adding the person restores it."""
    store = Store(hass, STORAGE_VERSION, storage_key(entry.entry_id))
    stored = await store.async_load()
    if stored and stored.get("entries"):
        archived = {**stored, "removed_at": dt_util.utcnow().isoformat()}
        await Store(
            hass,
            STORAGE_VERSION,
            removed_storage_key(entry.data[CONF_STATISTIC_ID]),
        ).async_save(archived)
    await store.async_remove()
    # The long-term statistics are deliberately kept: they are the second
    # recovery source if there is no archived store (older versions deleted it).
