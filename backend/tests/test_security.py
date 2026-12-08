from app.security.crypto import decrypt_secret, encrypt_secret, mask_secret
from app.security.passwords import hash_password, verify_password
from app.security.sessions import hash_session_token


def test_argon2_roundtrip():
    digest = hash_password("correct horse battery staple")
    assert digest.startswith("$argon2id$")
    assert verify_password(digest, "correct horse battery staple")
    assert not verify_password(digest, "wrong")


def test_fernet_secret_roundtrip_and_mask():
    encrypted = encrypt_secret("sk-super-secret-1234")
    assert encrypted and encrypted != "sk-super-secret-1234"
    assert decrypt_secret(encrypted) == "sk-super-secret-1234"
    assert mask_secret(encrypted) == "sk-••••1234"
    assert encrypt_secret("") is None
    assert decrypt_secret(None) is None


def test_session_token_hash_is_deterministic_sha256():
    assert hash_session_token("abc") == hash_session_token("abc")
    assert len(hash_session_token("abc")) == 64
    assert hash_session_token("abc") != hash_session_token("abd")
