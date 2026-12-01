# Weight Tracker — custom Home Assistant integration

One config entry per person. Users log weigh-ins by hand (card or `weight_tracker.add_entry`)
or automatically from a smart-scale entity. History is mirrored into long-term statistics.

## Layout

- `custom_components/weight_tracker/` — the integration (the only shipped code)
  - `__init__.py` — entry setup/unload, card registration, v1→v2 migration
  - `config_flow.py` — add person + options flow
  - `data.py` — `WeightData`: storage, validation, dispatcher notifications
  - `entity.py` — base `WeightEntity` (push updates, device info)
  - `sensor.py` — latest weight + `entries` history attribute + entity services
  - `scale.py` — 30s settle logic for auto-logging from a scale entity
  - `statistics.py` — best-effort long-term statistics import (never fatal)
  - `frontend/weight-tracker-card.js` — dashboard card + editor
- `tests/` — pytest suite (`pytest-homeassistant-custom-component`)

## Commands

Home Assistant's C dependencies have no Windows wheels (`lru-dict` needs MSVC), so the
suite runs under WSL. `scripts/test-wsl.sh` creates `.venv-wsl` on first run; if the
environment needs rebuilding, run `scripts/bootstrap-wsl.sh` first (it uses zig as the
C compiler, so no `build-essential`/sudo is required).

```powershell
wsl -d Ubuntu-26.04 -- bash scripts/test-wsl.sh            # run tests
wsl -d Ubuntu-26.04 -- bash scripts/test-wsl.sh -k scale   # subset
wsl -d Ubuntu-26.04 -- bash -lc "cd '/mnt/c/...' && .venv-wsl/bin/ruff check ."
```

## Rules

- Weights are stored and compared in **kg**; imperial is display/input only.
- An entry is keyed by `YYYY-MM-DD`; adding the same date **replaces** it.
- Removing a person keeps a copy of their entries (keyed by `statistic_id`), so
  adding the same name again restores the history; long-term statistics are a
  best-effort second source for entries lost by older versions.
- Never change an existing `unique_id`, `statistic_id`, or entity ID format — users
  have history and statistics attached to them. Migrations go through
  `async_migrate_entry` + a `VERSION` bump.
- Network/state I/O belongs in `ScaleListener` / `WeightData`, not in entity properties.
- The card finds its sensor by entity attributes: a `sensor.*` state whose attributes
  contain an `entries` list plus a `unit` key (older sensors used `imperial_switch`).
  Keep that contract or update the card in the same change.
- `strings.json` and `translations/en.json` must stay identical; edit both.
- Changes must keep the integration loading without a config entry (`async_setup` only
  registers the card).
- Best-effort features (statistics) must never raise into the HA event loop.

## Environment

- Target: current Home Assistant on Python 3.14 (matches the production VM).
- Local tests run on Python 3.13 — avoid 3.14-only syntax.

## Not in this repo

- Deployment to the HA VM (`robocopy` over the SMB share + restart) is not scripted yet.
