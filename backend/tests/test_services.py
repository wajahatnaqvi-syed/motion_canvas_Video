"""
Basic tests for backend services.
Run: pytest tests/ -v
"""

import json
import pytest
from services.gemini_service import _extract_json_object, _extract_json_array


class TestJsonExtraction:
    """Unit tests for Gemini response parsing helpers."""

    def test_extract_valid_object(self):
        text = 'Here is the result: {"slides": ["a", "b"], "imagePrompt": "test"} done.'
        result = _extract_json_object(text)
        assert result is not None
        assert result["slides"] == ["a", "b"]
        assert result["imagePrompt"] == "test"

    def test_extract_nested_object(self):
        text = '{"outer": {"inner": true}, "list": [1, 2]}'
        result = _extract_json_object(text)
        assert result is not None
        assert result["outer"]["inner"] is True

    def test_extract_no_object(self):
        assert _extract_json_object("no json here") is None

    def test_extract_valid_array(self):
        text = 'Some text ["hello", "world"] more text'
        result = _extract_json_array(text)
        assert result == ["hello", "world"]

    def test_extract_nested_array(self):
        text = '[[1, 2], [3, 4]]'
        result = _extract_json_array(text)
        assert result == [[1, 2], [3, 4]]

    def test_extract_no_array(self):
        assert _extract_json_array("no array here") is None

    def test_extract_with_markdown_fences(self):
        text = '```json\n{"slides": ["a"]}\n```'
        cleaned = text.replace("```json\n", "").replace("\n```", "")
        result = _extract_json_object(cleaned)
        assert result is not None
        assert result["slides"] == ["a"]
