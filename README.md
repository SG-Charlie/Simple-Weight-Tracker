# Simple Weight Tracker

A Home Assistant custom integration for recording weigh-ins, charting weight history, and optionally logging readings from a smart scale. Add one integration entry per person. Weights are stored in kilograms; each person can choose kg, lb, or stone-and-pounds for display.

<!-- ha-marketplace:exclude-start -->
## Installation

### Home Assistant Marketplace (recommended)

[![Open in Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=SG-Charlie&repository=Simple-Weight-Tracker&category=integration)

In Home Assistant 2026.11 and newer, open **Settings > Marketplace**, find **Simple Weight Tracker**, and install it. You can also use the button above to open it directly in your Home Assistant. HACS is not required for this method.

### HACS (alternative)

For older Home Assistant versions, or if you prefer HACS:

1. Install [HACS](https://hacs.xyz/) if you don't already have it.
2. In HACS, add `https://github.com/SG-Charlie/Simple-Weight-Tracker` as a custom repository (category: **Integration**).
3. Install **Simple Weight Tracker** and restart Home Assistant.

### Manual (alternative)

Copy the `custom_components/weight_tracker` folder into your Home Assistant `config/custom_components/` directory, then restart Home Assistant.

After installing by any method, add **Simple Weight Tracker** from **Settings > Devices & services > Add integration** (once for each person).
<!-- ha-marketplace:exclude-end -->

## Use

The integration creates a weight sensor and a days-since-weigh-in sensor for each person. Add the **Weight Tracker** card from the dashboard card picker to log entries and view history. You can also use the `weight_tracker.add_entry`, `weight_tracker.remove_entry`, and `weight_tracker.set_unit` services on that person's weight sensor.

To log automatically, select a sensor or `input_number` scale entity when adding the person. A stable reading is saved after 30 seconds; another reading on the same day replaces it. Optional minimum and maximum accepted weights are available in the integration options.

### CSV history

Use the `weight_tracker.export_entries` and `weight_tracker.import_entries` actions with the person's config entry. Export returns CSV in the action response. Import merges entries by date: an imported entry replaces the existing value for that date, while other dates are kept.

CSV headers may use `date,weight_kg`, `date,weight_lb`, or `date,weight`; a headerless file may contain `date,weight_kg` values. Example:

```csv
date,weight_kg
2025-01-02,81.25
```
<img width="640" height="408" alt="image" src="https://github.com/user-attachments/assets/80d4ffb0-3376-4c3d-bb1c-1a9864c1df15" />

