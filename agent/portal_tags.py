"""Compatibility name for ``agent.conversation_scope``: pinned catalog plugins import these
helpers from ``agent.portal_tags``."""

from agent.conversation_scope import (
    get_affinity_scope,
    get_conversation_context,
    reset_affinity_scope,
    reset_conversation_context,
    set_affinity_scope,
    set_conversation_context,
)
