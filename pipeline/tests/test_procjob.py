import ctypes
import os

import pytest
from wtp import procjob


@pytest.mark.skipif(os.name != "nt", reason="job objects are Windows-only")
def test_a_failed_call_is_named_in_the_error():
    ctypes.set_last_error(5)  # ERROR_ACCESS_DENIED
    with pytest.raises(OSError, match="CreateJobObjectW: "):
        procjob._check(0, "CreateJobObjectW")
