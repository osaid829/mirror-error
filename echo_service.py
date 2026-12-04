"""Shared ECHO token issuance business logic used by local and Vercel handlers."""
import datetime


def create_ephemeral_token(client, now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    expire_time = now + datetime.timedelta(minutes=30)
    config = {
        "uses": 1,
        "expire_time": expire_time.isoformat(),
        "new_session_expire_time": (now + datetime.timedelta(minutes=1)).isoformat(),
        "http_options": {"api_version": "v1beta"},
    }
    token = client.auth_tokens.create(config=config)
    return {"token": token.name, "expires_at": expire_time.isoformat()}
