"""Author classification and fresh membership checks for owner-held durable native inputs."""
import asyncio


def is_automated_message(message) -> bool:
    """True for bot- or webhook-authored messages. Discord only guarantees ``webhook_id`` on
    webhook posts (the author object is the webhook's id/name/avatar, with ``bot`` optional), so
    ``author.bot`` alone admits a flagless webhook as a person and bypasses DISCORD_ALLOW_BOTS."""
    return bool(getattr(getattr(message, "author", None), "bot", False)
                or isinstance(getattr(message, "webhook_id", None), int))


class DiscordAuthorizationMixin:
    async def reauthorize_native_roles(self, source):
        from plugins.platforms.discord.adapter import _read_dm_role_auth_guild
        from gateway.config import Platform, PlatformConfig, load_gateway_config
        from discord import HTTPException

        # Recovery reads current transport-scoped policy, resolved like ingress: the same gate
        # resolver over the Discord config the loader builds now. An operator's env/.env value
        # still wins; a YAML-bridged env copy is refreshed by that load, so a role removed from
        # config.yaml is revoked at once, as for ingress (DiscordLiveGatesMixin).
        def policy():
            current = load_gateway_config().platforms.get(Platform.DISCORD) or PlatformConfig()
            raw = self._gate_raw('allowed_roles', 'DISCORD_ALLOWED_ROLES', config=current)
            roles = {int(str(item).strip()) for item in self._gate_csv_set(raw)
                     if str(item).strip().isdigit()}
            guild_id = _read_dm_role_auth_guild() if source.chat_type == 'dm' else source.scope_id
            return roles, guild_id

        roles, guild_id = policy()
        if not roles or guild_id is None or self._client is None:
            return False
        try:
            guild = self._client.get_guild(int(guild_id))
            uid = int(source.user_id)
        except (TypeError, ValueError):
            return False
        if guild is None:
            return False
        client = self._client
        try:
            member = await asyncio.wait_for(guild.fetch_member(uid), timeout=10)
        except (HTTPException, TimeoutError, OSError):
            return False
        # The entry-time scope carries a prepared secret snapshot that only Ocade's own .env writes
        # retire, so re-binding the home would replay it. Read the secrets fresh (off the loop) and
        # bind those: an operator's .env edit during SDK I/O revokes this check. A failed read
        # propagates and the caller refuses; it never falls back to the snapshot.
        from gateway.run import _profile_runtime_scope
        from ocade_constants import get_ocade_home
        from tui_gateway.launch_profile_policy import owner_secret_scope
        home = get_ocade_home()
        fresh_secrets = await asyncio.to_thread(owner_secret_scope, home)
        with _profile_runtime_scope(home, fresh_secrets):
            current_policy = policy()
        if self._client is not client or current_policy != (roles, guild_id):
            return False
        return (member.id == uid and member.guild.id == int(guild_id)
                and any(role.id in roles for role in member.roles))
