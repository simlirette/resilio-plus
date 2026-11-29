"""HYROX add-on for the Claude Code coach (spec: docs/superpowers-optimized/specs/2026-11-28-hyrox-design.md).

HYROX layers on top of the running + lifting pipeline; it never replaces it. Everything here is gated
on ``goal.type == "hyrox"`` or a ``profile.hyrox`` section.
"""
