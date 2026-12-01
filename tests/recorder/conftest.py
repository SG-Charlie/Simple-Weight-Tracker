"""Recorder-specific tests.

The parent conftest enables custom integrations, which needs the ``hass``
fixture before the recorder starts. These tests only exercise plain modules,
so the override keeps the recorder able to set up first.
"""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations():
    yield
