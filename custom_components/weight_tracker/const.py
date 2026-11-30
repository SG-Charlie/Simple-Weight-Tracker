"""Constants for Weight Tracker."""

DOMAIN = "weight_tracker"

STORAGE_VERSION = 1

KG_PER_LB = 0.45359237
MIN_KG = 20.0
MAX_KG = 400.0

CONF_NAME = "name"
CONF_STATISTIC_ID = "statistic_id"

# Options (editable later through "Configure")
CONF_PERSON = "person"
CONF_SCALE = "scale_entity"
CONF_SCALE_MIN = "scale_min_kg"
CONF_SCALE_MAX = "scale_max_kg"

# A scale often reports several readings while someone steps on and settles.
# The last reading is saved once the scale has been quiet for this long.
SCALE_SETTLE_SECONDS = 30
