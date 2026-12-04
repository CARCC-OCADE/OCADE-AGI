"""Tests for the /version slash command."""

from unittest.mock import patch

from cli import OcadeCLI






def test_process_command_version_prints_version_info():
    cli_obj = OcadeCLI.__new__(OcadeCLI)

    with patch("ocade_cli.main._print_version_info") as mock_print:
        assert cli_obj.process_command("/version") is True

    mock_print.assert_called_once_with(check_updates=True)
