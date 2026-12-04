import copy
import json
from pathlib import Path

import pytest

from kagger.filter import filter_spec

# The cases every implementation of the filter must agree on (see scripts/make-filter-cases.mjs).
# In the repository they live in tests/fixtures; a copy sits beside these tests so they also run
# from the package alone.
CASES = json.loads((Path(__file__).parent / "filter-cases.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_matches_the_reference_implementation(case):
    document = copy.deepcopy(case["document"])
    audience = case["audience"]
    result = filter_spec(document, roles=audience.get("roles"), show_internal=audience.get("showInternal", False))
    assert result == case["expected"]
    # Order matters to people reading the document, so it is kept as well.
    assert json.dumps(result) == json.dumps(case["expected"])
    assert document == case["document"], "the input must not be modified"


def test_passes_through_what_is_not_a_document():
    assert filter_spec(None) is None and filter_spec("text") == "text"
