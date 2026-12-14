import base64
import hashlib
import hmac
import json
import time
import uuid
from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

ACCESS_TTL_SECONDS = 900       # 15 minutes
REFRESH_TTL_SECONDS = 604800   # 7 days


def _b64_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def _b64_decode(data: str) -> bytes:
    padding = '=' * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _sign(message: str) -> str:
    secret = settings.SECRET_KEY.encode('utf-8')
    sig = hmac.new(secret, message.encode('utf-8'), hashlib.sha256).digest()
    return _b64_encode(sig)


def create_token(user: User, token_type: str = 'access') -> tuple[str, str]:
    now = int(time.time())
    ttl = ACCESS_TTL_SECONDS if token_type == 'access' else REFRESH_TTL_SECONDS
    jti = uuid.uuid4().hex
    header = {'alg': 'HS256', 'typ': 'JWT'}
    payload = {
        'sub': str(user.id),
        'username': user.username,
        'role': 'admin' if user.is_staff else 'student',
        'type': token_type,
        'jti': jti,
        'iat': now,
        'exp': now + ttl,
    }
    encoded_header = _b64_encode(json.dumps(header, separators=(',', ':')).encode('utf-8'))
    encoded_payload = _b64_encode(json.dumps(payload, separators=(',', ':')).encode('utf-8'))
    signing_input = f'{encoded_header}.{encoded_payload}'
    signature = _sign(signing_input)
    return f'{signing_input}.{signature}', jti


def decode_token(token: str, expected_type: str = 'access') -> dict:
    try:
        parts = token.split('.')
        if len(parts) != 3:
            raise AuthenticationFailed('Malformed token.')
        encoded_header, encoded_payload, signature = parts
        signing_input = f'{encoded_header}.{encoded_payload}'
        if not hmac.compare_digest(_sign(signing_input), signature):
            raise AuthenticationFailed('Invalid token signature.')
        payload = json.loads(_b64_decode(encoded_payload).decode('utf-8'))
    except AuthenticationFailed:
        raise
    except Exception:
        raise AuthenticationFailed('Unable to parse authentication token.')

    if payload.get('type') != expected_type:
        raise AuthenticationFailed('Invalid token type.')

    if int(payload.get('exp', 0)) < int(time.time()):
        raise AuthenticationFailed('Token has expired.')

    jti = payload.get('jti')
    if jti and cache.get(f'jwt_revoked:{jti}'):
        raise AuthenticationFailed('Token has been revoked.')

    return payload


def revoke_token(jti: str, ttl: int = REFRESH_TTL_SECONDS) -> None:
    if jti:
        cache.set(f'jwt_revoked:{jti}', True, timeout=ttl)


class JWTCookieOrHeaderAuthentication(BaseAuthentication):
    """Authenticates Bearer JWT tokens from Authorization header."""

    def authenticate_header(self, request):
        return 'Bearer realm="api"'

    def authenticate(self, request):
        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if not auth_header.startswith('Bearer '):
            return None
        token = auth_header.split(' ', 1)[1].strip()
        if not token:
            return None
        payload = decode_token(token, expected_type='access')
        try:
            user = User.objects.get(pk=int(payload['sub']), is_active=True)
        except (User.DoesNotExist, ValueError, KeyError):
            raise AuthenticationFailed('User account not found or inactive.')
        return (user, payload)
