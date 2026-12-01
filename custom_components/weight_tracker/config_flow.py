"""Config flow for Weight Tracker: one entry per person."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    EntitySelector,
    EntitySelectorConfig,
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
)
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
    MAX_KG,
    MIN_KG,
)

PERSON_SELECTOR = EntitySelector(EntitySelectorConfig(domain="person"))
SCALE_SELECTOR = EntitySelector(EntitySelectorConfig(domain=["sensor", "input_number"]))
KG_SELECTOR = NumberSelector(
    NumberSelectorConfig(
        min=MIN_KG, max=MAX_KG, step=0.1, unit_of_measurement="kg",
        mode=NumberSelectorMode.BOX,
    )
)


class WeightTrackerConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add a person; each person gets their own sensor, toggle and history."""

    VERSION = 2

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return WeightTrackerOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            name = (user_input.get(CONF_NAME) or "").strip()
            person = user_input.get(CONF_PERSON)
            if not name and person:
                state = self.hass.states.get(person)
                name = state.name if state else person.split(".", 1)[1].replace("_", " ").title()
            slug = slugify(name)
            if not slug:
                errors["base"] = "name_required"
            else:
                await self.async_set_unique_id(slug)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(
                    title=name,
                    data={CONF_NAME: name, CONF_STATISTIC_ID: f"{DOMAIN}:{slug}_weight"},
                    options={
                        k: user_input[k]
                        for k in (CONF_PERSON, CONF_SCALE)
                        if user_input.get(k)
                    },
                )
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {
                    vol.Optional(CONF_NAME): str,
                    vol.Optional(CONF_PERSON): PERSON_SELECTOR,
                    vol.Optional(CONF_SCALE): SCALE_SELECTOR,
                }
            ),
            errors=errors,
        )


class WeightTrackerOptionsFlow(OptionsFlow):
    """Change the linked person, smart scale and scale bounds later."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            lo, hi = user_input.get(CONF_SCALE_MIN), user_input.get(CONF_SCALE_MAX)
            if lo is not None and hi is not None and lo >= hi:
                errors["base"] = "bounds_order"
            else:
                return self.async_create_entry(data=user_input)
        schema = vol.Schema(
            {
                vol.Optional(CONF_PERSON): PERSON_SELECTOR,
                vol.Optional(CONF_SCALE): SCALE_SELECTOR,
                vol.Optional(CONF_SCALE_MIN): KG_SELECTOR,
                vol.Optional(CONF_SCALE_MAX): KG_SELECTOR,
                vol.Optional(CONF_LOG_ENTRIES, default=True): bool,
            }
        )
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                schema, user_input if user_input is not None else self.config_entry.options
            ),
            errors=errors,
        )
